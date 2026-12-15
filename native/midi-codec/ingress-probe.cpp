#include "../midi-companion/IngressHandoff.hpp"
#include "../midi-companion/NativeBatch.hpp"
#include <cstdlib>
#include <iostream>
#include <new>
#include <thread>

// Only this isolated executable instruments ordinary C++ allocation. Startup,
// fixture construction, consumer work and reporting are outside the interval.
namespace {
thread_local bool observing = false;
thread_local std::uint64_t allocations = 0;
}
void* operator new(std::size_t size) {
  if (observing) ++allocations;
  if (void* result = std::malloc(size ? size : 1)) return result;
  throw std::bad_alloc();
}
void* operator new[](std::size_t size) { return ::operator new(size); }
void operator delete(void* ptr) noexcept { std::free(ptr); }
void operator delete[](void* ptr) noexcept { std::free(ptr); }
void operator delete(void* ptr, std::size_t) noexcept { std::free(ptr); }
void operator delete[](void* ptr, std::size_t) noexcept { std::free(ptr); }

// Expected widths, groups and permission classes are independent of the
// production word-count table. Every callback boundary can split a packet.
bool verify_framing() {
  using namespace lemmings::companion;
  using S = Framer::Status;
  Framer frame;
  auto check = [&](std::initializer_list<std::uint32_t> input, unsigned groups,
                   unsigned permissions, S expected) {
    std::size_t i = 0;
    for (const auto word : input) {
      auto status = frame.push(word, -100 + static_cast<int>(i), 100 + i, groups, permissions);
      ++i;
      if (status != (i == input.size() ? expected : S::pending)) return false;
      if (status == S::pending && !frame.packet().empty()) return false;
    }
    return frame.source_ns == -100 && frame.arrival_us == 100 && frame.size == 0 &&
           frame.packet().size() == input.size() && std::equal(input.begin(), input.end(), frame.packet().begin());
  };
  for (unsigned flags = 0; flags < 16; ++flags) {
    if (!check({0x10fe0000}, 1, flags, flags & 4 ? S::dispatchable : S::filtered) ||
        !check({0x11f80000}, 2, flags, flags & 2 ? S::dispatchable : S::filtered) ||
        !check({0x30030102, 0x03000000}, 1, flags, flags & 1 ? S::dispatchable : S::filtered) ||
        !check({0x50030180, 0xff000000, 0, 0}, 1, flags, flags & 1 ? S::dispatchable : S::filtered) ||
        !check({0x00200001}, 0, flags, flags & 8 ? S::dispatchable : S::filtered) ||
        !check({0xf0000101, 31, 0, 0}, 0, flags, flags & 8 ? S::dispatchable : S::filtered) ||
        !check({0xd1100000, 50000000, 0, 0}, 2, flags, S::dispatchable) ||
        !check({0xd1100000, 50000000, 0, 0}, 1, flags, S::filtered) ||
        !check({0x21903c40}, 1, flags, S::filtered) ||
        !check({0x10fe0001}, 1, flags, S::malformed)) return false;
  }
  for (const auto type : {6u, 7u, 8u, 9u, 10u, 11u, 12u, 14u}) {
    const auto word = type << 28;
    if (type < 8 ? !check({word}, 1, 0, S::framing_only) :
        type < 11 ? !check({word, 1}, 1, 0, S::framing_only) :
        type < 14 ? !check({word, 1, 2}, 1, 0, S::framing_only) :
                    !check({word, 1, 2, 3}, 1, 0, S::framing_only)) return false;
  }
  if (frame.push(0x40903c00, 1, 1, 1, 0) != S::pending) return false;
  frame.reset(19);
  return frame.loss_generation == 19 && frame.packet().empty() &&
         check({0x20903c40}, 1, 0, S::dispatchable);
}

bool verify_registry() {
  using namespace lemmings::companion;
  FenceRegistry registry;
  std::array<std::shared_ptr<IngressFence>, 64> entries;
  for (std::uint32_t i = 0; i < entries.size(); ++i) {
    auto &row = entries[i];
    row = std::make_shared<IngressFence>();
    row->session = i < 32 ? 1 : 2;
    row->grant = 1 + i % 32;
    if (!registry.insert(row) || registry.insert(row)) return false;
  }
  auto replacement = std::make_shared<IngressFence>();
  replacement->session = 3;
  replacement->grant = 1;
  if (registry.insert(replacement)) return false;
  std::thread reader([&] {
    for (unsigned iteration = 0; iteration < 2048; ++iteration) {
      registry.cancel(1, 1, 7);
      registry.revoke(1, 1);
    }
  });
  registry.erase(entries[0]);
  const bool reused = registry.insert(replacement);
  reader.join();
  registry.erase(entries[0]);
  registry.cancel(3, 1, 8);
  if (!reused || !replacement->live || replacement->closing ||
      replacement->cancellation_requested(7) || !replacement->cancellation_requested(8))
    return false;
  registry.revoke(1);
  for (std::size_t i = 1; i < entries.size(); ++i)
    if (entries[i]->live.load() != (i >= 32)) return false;
  return replacement->live;
}

int main() {
  if (!verify_registry()) return 6;
  if (!verify_framing()) return 5;
  using namespace lemmings::companion;
  using clock = std::chrono::steady_clock;
  auto queue = std::make_shared<IngressHandoff>();
  auto fence = std::make_shared<IngressFence>();
  fence->session = 1; fence->grant = 7; fence->expires_us = 100000;
  FenceRegistry registry;
  if (!registry.insert(fence)) return 1;
  IngressBlock block;
  constexpr unsigned attempts = 16384;
  std::array<std::uint64_t, attempts> times{};
  std::size_t accepted = 0, consumed = 0;
  const auto drain = [&] {
    while (queue->pop(block)) {
      if (block.grant != 7 || block.session != 1 || block.count != 4 ||
          block.words[0] != 0x50030180 || block.words[1] != 0xff000000 ||
          block.source_timestamp_ns != -static_cast<std::int64_t>(block.arrival_us))
        return false;
      ++consumed;
    }
    return true;
  };
  for (unsigned index = 0; index < attempts; ++index) {
    {
      std::array<std::uint32_t, 4> words{0x50030180, 0xff000000, 0, 0};
      observing = true;
      const auto start = clock::now();
      accepted += queue->push(fence, words, -static_cast<std::int64_t>(index), index);
      times[index] = std::chrono::duration_cast<std::chrono::nanoseconds>(clock::now() - start).count();
      observing = false;
    }
    // Every burst exceeds the queue capacity, with no consumer until return.
    if (index % 128 == 127 && !drain()) return 2;
  }
  if (accepted != consumed || accepted != attempts / 2 || allocations ||
      queue->full != attempts - accepted || fence->loss_generation != attempts - accepted)
    return 3;
  std::sort(times.begin(), times.end());
  // Race cancellation and endpoint teardown with a producer holding only the
  // callback-owned references. Join before checking the retired boundary.
  std::atomic<bool> ready{}, release{};
  std::thread producer([queue, fence, &ready, &release] {
    std::array<std::uint32_t, 1> packet{0x10fe0000};
    ready.store(true);
    while (!release.load()) std::this_thread::yield();
    for (int index = 0; index < 4096; ++index)
      queue->push(fence, packet, index, 42);
  });
  while (!ready.load()) std::this_thread::yield();
  release.store(true);
  registry.cancel(1, 7, 12);
  registry.revoke(1, 7);
  registry.erase(fence);
  producer.join();
  std::array<std::uint32_t, 1> packet{0x10fe0000};
  if (!fence->cancellation_requested(12) || queue->push(fence, packet, 1, 42)) return 4;
  std::cout << "{\"framingVectors\":169,\"attempts\":" << attempts << ",\"accepted\":" << accepted
            << ",\"overflow\":" << attempts - accepted << ",\"ordinaryNewCalls\":" << allocations
            << ",\"p99Ns\":" << times[attempts * 99 / 100] << ",\"maximumNs\":" << times.back()
            << ",\"lateCallbackRefused\":true}\n";
}
