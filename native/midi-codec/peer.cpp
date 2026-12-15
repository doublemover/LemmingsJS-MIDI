#include "UmpBatchGuard.hpp"
#include "../midi-companion/NativeBatch.hpp"
// Resolve the independently pinned cmidi2 first. libremidi also ships
// a copy with the same include guard and different reserved-type widths.
#include <cmidi2.h>
#include "../midi-companion/RawIngress.hpp"
#include <libremidi/detail/midi_stream_decoder.hpp>
#include <thread>
#include <libremidi/libremidi.hpp>
#include <midi/channel_voice_message.h>
#include <array>
#include <bit>
#include <charconv>
#include <iostream>
#include <stdexcept>
#include <string_view>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace {
constexpr std::size_t maximum_line_bytes = 65536;
static_assert(lemmings::ump::RawSender<libremidi::midi_out>);

struct Tokens {
  std::string_view text;
  std::string_view take() {
    while (!text.empty() && text.front() == ' ') text.remove_prefix(1);
    const auto end = text.find(' '), count = end == text.npos ? text.size() : end;
    const auto token = text.substr(0, count); text.remove_prefix(count);
    return token;
  }
  std::uint32_t number(std::uint32_t maximum = 0xffffffffu, int base = 10) {
    const auto token = take(); std::uint32_t value = 0;
    const auto result = std::from_chars(token.data(), token.data() + token.size(), value, base);
    if (token.empty() || result.ec != std::errc{} || result.ptr != token.data() + token.size() || value > maximum) throw std::invalid_argument("integer");
    return value;
  }
  void finish() { if (!take().empty()) throw std::invalid_argument("trailing-token"); }
};

void words_json(std::span<const std::uint32_t> words) {
  std::cout << '['; bool first = true;
  for (const auto word : words) { if (!first) std::cout << ','; std::cout << word; first = false; }
  std::cout << ']';
}

void wire_hex(std::span<const std::uint32_t> words) {
  constexpr char digits[] = "0123456789abcdef";
  std::cout << '"';
  for (const auto word : words) for (int shift = 28; shift >= 0; shift -= 4) std::cout << digits[(word >> shift) & 15];
  std::cout << '"';
}

struct Sender {
  std::vector<std::uint32_t>& caller;
  std::size_t fail_at, throw_at;
  bool mutate, out_of_memory;
  std::size_t attempts = 0;
  std::vector<std::uint32_t> accepted;
  std::vector<std::size_t> counts;
  std::vector<std::size_t> offsets;
  stdx::error send_ump(const std::uint32_t* words, std::size_t count, std::size_t offset) {
    offsets.push_back(offset);
    ++attempts; counts.push_back(count);
    if (mutate) for (auto& word : caller) word = 0xffffffffu;
    if (attempts == throw_at && out_of_memory) throw std::bad_alloc();
    if (attempts == throw_at) throw std::runtime_error("controlled-sender-failure");
    if (attempts == fail_at) return std::errc::io_error;
    accepted.insert(accepted.end(), words, words + count); return {};
  }
};

void batch(Tokens& input, bool out_of_memory) {
  const auto fail = input.number(4096), throws = input.number(4096), mutate = input.number(1);
  const auto count = input.number(lemmings::ump::maximum_words);
  std::vector<std::uint32_t> words; words.reserve(count);
  for (std::size_t i = 0; i < count; ++i) words.push_back(input.number(0xffffffffu, 16));
  input.finish();
  Sender sender{words, fail, throws, bool(mutate), out_of_memory, 0, {}, {}, {}};
  sender.offsets.reserve(count);
  sender.accepted.reserve(count); sender.counts.reserve(count);
  const auto result = lemmings::ump::dispatch(words, sender);
  std::cout << "{\"kind\":\"batch\",\"attemptedPackets\":" << result.attempted_packets
            << ",\"acceptedPackets\":" << result.accepted_packets << ",\"acceptedWords\":" << result.accepted_words
            << ",\"failureWordOffset\":" << result.failure_word_offset << ",\"reason\":";
  if (result.reason) std::cout << '"' << result.reason << '"'; else std::cout << "null";
  std::cout << ",\"failedPacketUnconfirmed\":" << (result.failed_packet_unconfirmed ? "true" : "false")
            << ",\"callbackWordCounts\":[";
  for (std::size_t i = 0; i < sender.counts.size(); ++i) { if (i) std::cout << ','; std::cout << sender.counts[i]; }
  std::cout << "],\"callbackWordOffsets\":[";
  for (std::size_t i = 0; i < sender.offsets.size(); ++i) { if (i) std::cout << ','; std::cout << sender.offsets[i]; }
  std::cout << "],\"acceptedPrefixWords\":"; words_json(sender.accepted);
  std::cout << ",\"acceptedPrefixWireHex\":"; wire_hex(sender.accepted); std::cout << "}\n";
}

void typed(Tokens& input) {
  const auto kind = input.number(3), group = input.number(15), channel = input.number(15);
  const auto index = input.number(127), detail = input.number(kind == 0 ? 255 : 127);
  const auto value = input.number(kind == 0 ? 65535 : 0xffffffffu), attribute = input.number(65535); input.finish();
  if ((kind != 0 && attribute) || (kind == 1 && detail) || (kind == 0 && !detail && attribute)) throw std::invalid_argument("reserved-field");
  midi::universal_packet ni;
  std::uint64_t cmidi = 0;
  switch (kind) {
    case 0:
      ni = midi::make_midi2_note_on_message(group, channel, index, midi::velocity{std::uint16_t(value)}, detail, attribute);
      cmidi = static_cast<std::uint64_t>(cmidi2_ump_midi2_note_on(group, channel, index, detail, value, attribute)); break;
    case 1:
      ni = midi::make_midi2_control_change_message(group, channel, index, midi::controller_value{value});
      cmidi = static_cast<std::uint64_t>(cmidi2_ump_midi2_cc(group, channel, index, value)); break;
    case 2:
      ni = midi::make_registered_controller_message(group, channel, index, detail, midi::controller_value{value});
      cmidi = static_cast<std::uint64_t>(cmidi2_ump_midi2_rpn(group, channel, index, detail, value)); break;
    default:
      ni = midi::make_relative_registered_controller_message(group, channel, index, detail, midi::controller_increment{std::bit_cast<std::int32_t>(value)});
      cmidi = static_cast<std::uint64_t>(cmidi2_ump_midi2_relative_rpn(group, channel, index, detail, value));
  }
  const std::array<std::uint32_t, 2> cmidi_words{std::uint32_t(cmidi >> 32), std::uint32_t(cmidi)};
  std::cout << "{\"kind\":\"typed\",\"ni\":"; words_json({ni.data, 2});
  std::cout << ",\"cmidi2\":"; words_json(cmidi_words);
  std::cout << ",\"niWireHex\":"; wire_hex({ni.data, 2});
  std::cout << ",\"cmidi2WireHex\":"; wire_hex(cmidi_words); std::cout << "}\n";
}

void scale(Tokens& input) {
  const auto from = input.number(32), to = input.number(32), value = input.number(); input.finish();
  if (!from || !to || (from < 32 && value >= (std::uint32_t(1) << from))) throw std::invalid_argument("resolution");
  std::uint32_t result = 0;
  if (from == 7 && to == 16) result = midi::upsample_7_to_16bit(value);
  else if (from == 7 && to == 32) result = midi::upsample_7_to_32bit(value);
  else if (from == 14 && to == 32) result = midi::upsample_14_to_32bit(value);
  else if (from == 16 && to == 7) result = midi::downsample_16_to_7bit(value);
  else if (from == 32 && to == 7) result = midi::downsample_32_to_7bit(value);
  else if (from == 32 && to == 14) result = midi::downsample_32_to_14bit(value);
  else throw std::invalid_argument("unsupported-resolution-pair");
  std::cout << "{\"kind\":\"scale\",\"value\":" << result << "}\n";
}

void widths(Tokens& input) {
  input.finish(); std::cout << "{\"kind\":\"widths\",\"rows\":[";
  for (std::uint32_t type = 0; type < 16; ++type) {
    const midi::universal_packet ni{type << 28, 0x12345678u, 0x90abcdefu, 0x76543210u};
    const libremidi::ump lib{ni}; const midi::universal_packet copy = lib;
    if (type) std::cout << ',';
    std::cout << "{\"type\":" << type << ",\"guard\":" << lemmings::ump::word_counts[type]
              << ",\"ni\":" << ni.size() << ",\"cmidi2\":" << unsigned(cmidi2_ump_get_num_bytes(ni.data[0])) / 4
              << ",\"libremidi\":" << lib.size() << ",\"libremidiIterator\":" << lib.end() - lib.begin()
              << ",\"niRoundtrip\":" << (std::equal(ni.data, ni.data + 4, copy.data) ? "true" : "false") << '}';
  }
  std::cout << "]}\n";
}

void lower(Tokens& input) {
  const auto opcode = input.number(1), value = input.number(opcode ? 0xffffffffu : 65535); input.finish();
  auto ni = opcode ? midi::make_registered_controller_message(0, 0, 0, 0, midi::controller_value{value})
                   : midi::make_midi2_note_on_message(0, 0, 60, midi::velocity{std::uint16_t(value)});
  const auto lowered = midi::as_midi1_channel_voice_message(midi::midi2_channel_voice_message_view{ni});
  std::array<std::uint8_t, 32> bytes{};
  const auto count = cmidi2_convert_single_ump_to_midi1(bytes.data(), bytes.size(), ni.data);
  if (count > bytes.size()) throw std::runtime_error("peer-output-bound");
  std::cout << "{\"kind\":\"lower\",\"niWord\":";
  if (lowered) std::cout << lowered->data[0]; else std::cout << "null";
  std::cout << ",\"cmidi2Bytes\":[";
  for (std::size_t at = 0; at < count; ++at) { if (at) std::cout << ','; std::cout << unsigned(bytes[at]); }
  std::cout << "]}\n";
}

// Exercise the shipping queue without opening an endpoint. All batches use
// the same clock tick, including the eight full Data128 control slots.
void queue_pressure(Tokens& input) {
  using namespace lemmings::companion;
  input.finish();
  BatchQueue queue;
  std::size_t writes = 0, actors = 0, releases = 0;
  std::uint64_t ordinal = 0;
  auto enqueue = [&](Priority priority, std::vector<std::uint32_t> words) {
    PendingBatch batch;
    batch.session = batch.grant = batch.execution = 1;
    batch.deadline = 100;
    batch.ordinal = ++ordinal;
    batch.priority = priority;
    batch.words = std::move(words);
    if (queue.can_admit(batch)) return false;
    queue.insert(std::move(batch));
    return true;
  };
  for (std::size_t i = 0; i < 8; ++i) {
    std::vector<std::uint32_t> data;
    for (std::size_t packet = 0; packet <= i; ++packet)
      data.insert(data.end(), {i % 2 ? 0x50010000u : 0x50900000u, 0, 0, 0});
    if (!enqueue(Priority::control, std::move(data))) throw std::logic_error("control capacity");
  }
  if (enqueue(Priority::control, {0x50010000u, 0, 0, 0})) throw std::logic_error("control overflow");
  std::vector<std::uint32_t> on, off;
  for (std::uint32_t i = 0; i < 1024; ++i) {
    const auto address = ((i / 128) << 16) | ((i % 128) << 8);
    on.insert(on.end(), {0x40900000u | address, 0x80000000u});
    off.insert(off.end(), {0x40800000u | address, 0});
  }
  if (!enqueue(Priority::performance, std::move(on)) || !enqueue(Priority::release, std::move(off)) || queue.due(99))
    throw std::logic_error("deadline admission");
  std::uint64_t bulk_sequence = 0;
  while (auto batch = queue.due(100)) {
    const auto packets = lemmings::ump::validate_batch(batch->words);
    if (packets.error.code) throw std::logic_error("queue fixture");
    if (batch->priority == Priority::control) {
      if (releases != 1024 || batch->ordinal <= bulk_sequence) throw std::logic_error("bulk priority");
      bulk_sequence = batch->ordinal;
      writes += packets.packets.size();
    } else if (batch->priority == Priority::performance) actors += packets.packets.size();
    else {
      if (actors != 1024) throw std::logic_error("release before onset");
      releases += packets.packets.size();
    }
  }
  std::cout << "{\"kind\":\"queue\",\"onsets\":" << actors << ",\"releases\":" << releases
            << ",\"bulkPackets\":" << writes << ",\"pendingWords\":" << queue.pending_words() << "}\n";
}

void ingress(Tokens& input) {
  using namespace lemmings::companion;
  input.finish();
  auto handoff = std::make_shared<IngressHandoff>();
  auto fence = std::make_shared<IngressFence>(), neighbor = std::make_shared<IngressFence>();
  fence->session = neighbor->session = 3;
  fence->grant = 7; neighbor->grant = 8;
  fence->expires_us = neighbor->expires_us = 100;
  const auto configuration = raw_ingress(fence, handoff, [] { return 42; });
  if (configuration.on_message || !configuration.on_raw_data || configuration.ignore_sysex ||
      configuration.ignore_timing || configuration.ignore_sensing || configuration.midi1_channel_events_to_midi2)
    throw std::logic_error("duplicate or filtered callback");
  libremidi::midi2::input_state_machine decoder{configuration};
  std::array<std::uint32_t, 9> fixture{0x00200001, 0x10f80000, 0x30030102, 0x03000000,
                                     0x50030180, 0xff000000, 0, 0, 0x21903c7f};
  const auto expected = fixture;
  decoder.on_bytes_multi(fixture, -9223372036854775807LL);
  fixture.fill(0);
  IngressBlock row;
  if (!handoff->pop(row) || row.count != expected.size() || row.grant != 7 || row.session != 3 ||
      row.source_timestamp_ns != -9223372036854775807LL || row.arrival_us != 42 ||
      !std::equal(expected.begin(), expected.end(), row.words.begin()) || handoff->pop(row))
    throw std::logic_error("raw copy");
  const auto batch = lemmings::ump::validate_batch(expected);
  if (batch.error.code || batch.packets.size() != 5) throw std::logic_error("five packets");
  for (const auto &packet : batch.packets) {
    const auto words = std::span{expected}.subspan(packet.offset, packet.words);
    if (!permits_packet(words, 3, 15) || permits_packet(words, 1, 0))
      throw std::logic_error("raw permissions");
  }
  for (std::size_t i = 0; i < ingress_capacity; ++i) decoder.on_bytes_multi(expected, i);
  decoder.on_bytes_multi(expected, 0);
  if (handoff->full != 1 || handoff->drained_loss(*fence, 0)) throw std::logic_error("overflow");
  std::size_t drained = 0;
  while (handoff->pop(row)) {
    if (row.loss_generation || row.source_timestamp_ns != static_cast<std::int64_t>(drained++))
      throw std::logic_error("fifo");
  }
  if (drained != ingress_capacity || handoff->drained_loss(*fence, 0) != 1 ||
      !handoff->push(neighbor, expected, 1, 41) || !handoff->pop(row) || row.loss_generation)
    throw std::logic_error("loss isolation");
  // A callback that outlives the endpoint retains only its fence and queue.
  fence->live = false;
  decoder.on_bytes_multi(expected, 4);
  if (handoff->pop(row) || handoff->retired != 1) throw std::logic_error("late callback");
  const auto produce = [&](std::uint32_t tag) {
    std::array<std::uint32_t, 4> data{tag, tag, tag, tag};
    for (int i = 0; i < 2048; ++i) handoff->push(neighbor, data, i, 42);
  };
  std::thread first(produce, 1), second(produce, 2);
  first.join(); second.join();
  std::size_t consumed = 0;
  while (handoff->pop(row)) {
    if (row.count != 4 || row.grant != 8 || !std::all_of(row.words.begin(), row.words.begin() + 4,
        [&](auto word) { return word == row.words[0]; })) throw std::logic_error("mixed producers");
    ++consumed;
  }
  if (consumed + neighbor->loss_generation != 4096 || fence->loss_generation != 1)
    throw std::logic_error("unaccounted concurrent ingress");
  std::cout << R"({"kind":"ingress","packets":5,"words":9,"callbacks":1,"drained":64,"concurrentAttempts":4096})" << '\n';
}

void command(std::string_view line) {
  Tokens input{line}; const auto operation = input.take();
  if (operation == "I") {
    input.finish();
    std::cout << "{\"kind\":\"identity\",\"schema\":\"lemmings-native-midi-codec-peer/v1\",\"deviceIO\":false,\"maximumWords\":4096,\"maximumLineBytes\":65536,\"ni_midi2\":\"" NI_MIDI2_REVISION "\",\"cmidi2\":\"" CMIDI2_REVISION "\",\"libremidi\":\"" LIBREMIDI_REVISION "\"}\n";
  } else if (operation == "W") widths(input);
  else if (operation == "B" || operation == "M") batch(input, operation == "M");
  else if (operation == "R") ingress(input);
  else if (operation == "Q") queue_pressure(input);
  else if (operation == "T") typed(input);
  else if (operation == "S") scale(input);
  else if (operation == "L") lower(input);
  else throw std::invalid_argument("operation");
}
}

int main() {
#ifdef _WIN32
  if (_setmode(_fileno(stdin), _O_BINARY) == -1 || _setmode(_fileno(stdout), _O_BINARY) == -1) return 2;
#endif
  std::array<char, maximum_line_bytes> line{}; std::size_t size = 0; char next = 0;
  while (std::cin.get(next)) {
    if (next != '\n') {
      if (size == line.size() || next == '\0' || next == '\r' || static_cast<unsigned char>(next) > 127) {
        std::cout << "{\"kind\":\"error\",\"reason\":\"line-bound-or-encoding\"}\n"; return 2;
      }
      line[size++] = next; continue;
    }
    try { command({line.data(), size}); }
    catch (const std::invalid_argument&) { std::cout << "{\"kind\":\"error\",\"reason\":\"invalid-command\"}\n"; }
    catch (...) { std::cout << "{\"kind\":\"error\",\"reason\":\"resource-or-peer-failure\"}\n"; return 3; }
    size = 0;
  }
  if (size) { std::cout << "{\"kind\":\"error\",\"reason\":\"unterminated-command\"}\n"; return 2; }
}
