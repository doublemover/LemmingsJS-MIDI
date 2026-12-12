#include "../midi-companion/IngressHandoff.hpp"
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

int main() {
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
  std::cout << "{\"attempts\":" << attempts << ",\"accepted\":" << accepted
            << ",\"overflow\":" << attempts - accepted << ",\"ordinaryNewCalls\":" << allocations
            << ",\"p99Ns\":" << times[attempts * 99 / 100] << ",\"maximumNs\":" << times.back()
            << ",\"lateCallbackRefused\":true}\n";
}
