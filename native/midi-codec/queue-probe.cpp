#include "../midi-companion/NativeBatch.hpp"
#include "../midi-companion/MidiCiCodec.hpp"
#include <chrono>
#include <iostream>
#include <stdexcept>

namespace {
using namespace lemmings::companion;
using Clock = std::chrono::steady_clock;
using Words = std::vector<std::uint32_t>;
constexpr std::size_t actors = 1024, rounds = 512;
struct Result {
  bool failure;
  bool is_set() const { return failure; }
};

// An independent synchronous receiver validates address ownership and order.
// No driver latency or transport bandwidth is modeled.
enum class Traffic { none, data, properties, discovery };
struct Receiver {
  std::array<unsigned, 2048> message{};
  std::size_t length{}, properties{}, discovery{};
  bool receive_ci(const std::uint32_t *words, std::size_t count) {
    if (count != 2 || words[0] >> 24 != 0x30 || starts) return false;
    const auto status = words[0] >> 20 & 15, bytes = words[0] >> 16 & 15;
    if (bytes > 6 || length + bytes > message.size() ||
        (status != (length ? 2u : 1u) && status != 3u)) return false;
    for (unsigned i = 2; i < bytes + 2; ++i) {
      const auto byte = (words[i / 4] >> (24 - 8 * (i % 4))) & 255;
      if (byte > 127) return false;
      message[length++] = byte;
      checksum = checksum * 33u + byte;
    }
    if (status != 3) return true;
    if (length < 13 || message[0] != 126 || message[1] != 127 || message[2] != 13 ||
        message[5] != 17 || message[6] || message[7] || message[8]) return false;
    if (message[3] == 54) {
      if (length < 22 || message[9] != 42 || message[10] || message[11] || message[12] ||
          message[13] != properties) return false;
      const auto offset = 16 + message[14] + 128 * message[15];
      if (offset + 6 + 1024 != length || message[offset] != 1 || message[offset + 1] ||
          message[offset + 2] != 1 || message[offset + 3] || message[offset + 4] || message[offset + 5] != 8) return false;
      for (unsigned i = 0; i < 1024; ++i) if (message[offset + 6 + i] != 65 + properties) return false;
      ++properties;
    } else if (message[3] == 0x70) {
      if (message[9] != 127 || message[10] != 127 || message[11] != 127 || message[12] != 127) return false;
      ++discovery;
    } else return false;
    length = 0;
    return true;
  }
  std::array<bool, actors> held{};
  std::size_t starts{}, controls{}, ends{}, bulk{}, clock{};
  std::uint32_t checksum{};
  Result send_ump(const std::uint32_t *words, std::size_t count) {
    const auto word = words[0], type = word >> 28;
    if (type == 3) return {!receive_ci(words, count)};
    if (type == 5) {
      if (count != 4 || ends != actors) return {true};
      for (std::size_t i = 0; i < count; ++i) checksum = checksum * 33u + words[i];
      ++bulk;
    } else if (type == 1) {
      if (word != 0x10f80000u || count != 1) return {true};
      ++clock;
    } else {
      if (type != 4 || count != 2) return {true};
      const auto address = ((word >> 16) & 15u) * 128u + ((word >> 8) & 127u);
      if (address >= actors) return {true};
      switch ((word >> 20) & 15u) {
      case 9:
        if (held[address]) return {true};
        held[address] = true; ++starts; break;
      case 10:
        if (!held[address]) return {true};
        ++controls; break;
      case 8:
        if (!held[address]) return {true};
        held[address] = false; ++ends; break;
      default: return {true};
      }
    }
    return {false};
  }
};
Words events(std::uint32_t opcode, std::size_t first) {
  Words result;
  result.reserve(256);
  for (std::size_t i = first; i < first + 128; ++i) {
    const auto address = static_cast<std::uint32_t>(((i / 128) << 16) | ((i % 128) << 8));
    result.push_back(0x40000000u | opcode << 20 | address);
    result.push_back(opcode == 10 ? static_cast<std::uint32_t>(i * 4000000u) : 0x80000000u);
  }
  return result;
}
Words bulkData(unsigned i) {
  Words result;
  for (unsigned j = 0; j < 32; ++j) {
    if (i % 2 == 0)
      result.insert(result.end(), {0x500e007du | (i << 8), 0x80818283u, 0x84858687u, 0xfcfdfeffu});
    else
      result.insert(result.end(), {0x51800010u | (i << 16), 0x00010001u, 0x007d0000u, j});
  }
  return result;
}
void distribution(std::array<std::uint64_t, rounds> &values) {
  std::sort(values.begin(), values.end());
  std::cout << "{\"p50Ns\":" << values[rounds / 2] << ",\"p95Ns\":" << values[rounds * 95 / 100]
            << ",\"p99Ns\":" << values[rounds * 99 / 100] << ",\"maximumNs\":" << values.back() << "}";
}
Words ci_request(Traffic traffic, unsigned request) {
  std::string command = "discovery 17 268435455 127 2048";
  if (traffic == Traffic::properties) {
    const std::string header = R"({"resource":"State","resId":"test","mutualEncoding":"Mcoded7","mediaType":"application/octet-stream"})";
    command = "pe-chunk 17 42 127 54 " + std::to_string(request) + " 1 1 " + std::to_string(header.size());
    for (unsigned char byte : header) command += " " + std::to_string(byte);
    command += " 1024";
    for (int i = 0; i < 1024; ++i) command += " " + std::to_string(65 + request);
  }
  Tokens input{command};
  const auto message = make_ci_message(input);
  Words words;
  midi::send_sysex7(message, 0, [&](const midi::data_message &packet) {
    words.push_back(packet.data[0]); words.push_back(packet.data[1]);
  });
  return words;
}
void measure(Traffic traffic) {
  const bool pressure = traffic == Traffic::data;
  const bool properties = traffic == Traffic::properties, discovery = traffic == Traffic::discovery;
  std::vector<Words> requests;
  if (properties || discovery) for (unsigned i = 0; i < 8; ++i) requests.push_back(ci_request(traffic, i));
  std::array<std::uint64_t, rounds> attacks{};
  std::array<std::uint64_t, rounds> terminal{}, complete{};
  std::size_t peakWords = 0, peakBatches = 0;
  std::uint64_t checksum = 0;
  for (unsigned n = 0; n < rounds; ++n) {
    BatchQueue queue;
    Receiver receiver;
    std::uint64_t sequence = 0;
    auto add = [&](Priority priority, Words words) {
      PendingBatch batch;
      batch.words = std::move(words); batch.priority = priority;
      batch.session = batch.grant = batch.execution = 1;
      batch.deadline = 10000; batch.ordinal = ++sequence;
      if (queue.can_admit(batch)) throw std::logic_error("Admission failed");
      queue.insert(std::move(batch));
    };
    for (const auto &request : requests) add(Priority::control, request);
    if (pressure) for (unsigned i = 0; i < 8; ++i) add(Priority::control, bulkData(i));
    for (unsigned i = 0; i < actors; i += 128) add(Priority::performance, events(9, i));
    for (unsigned i = 0; i < actors; i += 128) {
      auto pressureWords = events(10, i);
      if (!i) pressureWords.push_back(0x10f80000u);
      add(Priority::performance, std::move(pressureWords));
    }
    for (unsigned i = 0; i < actors; i += 128) add(Priority::release, events(8, i));
    peakWords = std::max(peakWords, queue.pending_words());
    peakBatches = std::max(peakBatches, queue.pending_batches());
    if (queue.due(9999)) throw std::logic_error("Early dispatch");
    const auto start = Clock::now();
    auto elapsed = [&] { return std::chrono::duration_cast<std::chrono::nanoseconds>(Clock::now() - start).count(); };
    while (auto batch = queue.due(10000)) {
      const auto result = lemmings::ump::dispatch(batch->words, receiver);
      if (result.reason || result.accepted_words != batch->words.size()) throw std::logic_error("Invalid dispatch");
      if (receiver.starts == actors && !attacks[n]) attacks[n] = elapsed();
      if (receiver.ends == actors && batch->priority == Priority::release) terminal[n] = elapsed();
    }
    complete[n] = elapsed();
    if (receiver.starts != actors || receiver.controls != actors || receiver.ends != actors ||
        receiver.length || receiver.properties != (properties ? 8u : 0u) || receiver.discovery != (discovery ? 8u : 0u) ||
        receiver.clock != 1 || receiver.bulk != (pressure ? 256u : 0u) ||
        queue.pending_words() || queue.pending_batches() || !terminal[n] ||
        std::any_of(receiver.held.begin(), receiver.held.end(), [](bool on) { return on; }))
      throw std::logic_error("Incomplete receiver lifecycle");
    checksum += receiver.checksum;
  }
  std::cout << "{\"peakWords\":" << peakWords << ",\"peakBatches\":" << peakBatches
            << ",\"bulkChecksum\":" << checksum << ",\"lastRelease\":";
  distribution(terminal);
  std::cout << ",\"lastAttack\":";
  distribution(attacks);
  std::cout << ",\"drained\":";
  distribution(complete);
  std::cout << "}";
}
}
int main() {
  std::cout << "{\"rounds\":" << rounds << ",\"actors\":" << actors << ",\"baseline\":";
  measure(Traffic::none);
  std::cout << ",\"bulk\":";
  measure(Traffic::data);
  std::cout << ",\"properties\":";
  measure(Traffic::properties);
  std::cout << ",\"discovery\":";
  measure(Traffic::discovery);
  std::cout << "}\n";
}
