#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <memory>
#include <mutex>
#include <span>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <Windows.h>
#endif
namespace lemmings::companion {
inline constexpr std::size_t maximum_ingress_words = 4096,
                             ingress_capacity = 64;
struct IngressFence {
  std::atomic<bool> live{true}, fault{false}, closing{false};
  std::atomic<std::uint64_t> expires_us{0}, loss_generation{0};
  std::array<std::atomic<std::uint32_t>, 16> cancelling{};
  bool cancellation_requested(std::uint32_t execution) const {
    for (const auto &entry : cancelling)
      if (entry.load(std::memory_order_acquire) == execution)
        return true;
    return false;
  }
  bool request_cancel(std::uint32_t execution) {
    for (auto &entry : cancelling) {
      std::uint32_t empty = 0;
      if (entry.load(std::memory_order_acquire) == execution ||
          entry.compare_exchange_strong(empty, execution,
                                        std::memory_order_acq_rel))
        return true;
    }
    live = false;
    return false;
  }
  void finish_cancel(std::uint32_t execution) {
    for (auto &entry : cancelling) {
      auto expected = execution;
      entry.compare_exchange_strong(expected, 0, std::memory_order_acq_rel);
    }
  }
  std::uint32_t session{}, grant{};
};
// Only the command reader and the companion owner use this registry.
// Device callbacks already hold their own fence and never take this lock.
class FenceRegistry {
  std::mutex mutex_;
  std::array<std::shared_ptr<IngressFence>, 64> entries_{};

public:
  bool insert(const std::shared_ptr<IngressFence> &fence) {
    if (!fence) return false;
    const std::lock_guard lock(mutex_);
    auto empty = entries_.end();
    for (auto at = entries_.begin(); at != entries_.end(); ++at) {
      if (!*at) {
        if (empty == entries_.end()) empty = at;
      } else if ((*at)->session == fence->session && (*at)->grant == fence->grant) {
        return false;
      }
    }
    if (empty == entries_.end()) return false;
    *empty = fence;
    return true;
  }
  void erase(const std::shared_ptr<IngressFence> &fence) {
    const std::lock_guard lock(mutex_);
    for (auto &entry : entries_)
      if (entry == fence) { entry.reset(); return; }
  }
  void revoke(std::uint32_t session, std::uint32_t grant = 0) {
    const std::lock_guard lock(mutex_);
    for (const auto &fence : entries_) {
      if (fence && fence->session == session &&
          (!grant || fence->grant == grant)) {
        fence->closing = true;
        fence->live = false;
      }
    }
  }
  void cancel(std::uint32_t session, std::uint32_t grant,
              std::uint32_t execution) {
    const std::lock_guard lock(mutex_);
    for (const auto &fence : entries_) {
      if (fence && fence->session == session && fence->grant == grant) {
        fence->request_cancel(execution);
        return;
      }
    }
  }
};
struct IngressBlock {
  std::array<std::uint32_t, maximum_ingress_words> words{};
  std::uint32_t session{}, grant{}, count{};
  std::int64_t source_timestamp_ns{};
  std::uint64_t arrival_us{}, loss_generation{};
};
// Windows condition-variable timeouts can round up to a whole system tick.
// Keep the auto-reset signal latched across the owner's drain-to-wait gap.
// No process-wide timer resolution changes or spins in the callback.
#ifdef _WIN32
class DeadlineWake {
  HANDLE signal_ = CreateEventW(nullptr, FALSE, FALSE, nullptr);
  HANDLE timer_ = CreateWaitableTimerExW(nullptr, nullptr,
      CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_MODIFY_STATE | SYNCHRONIZE);
  std::condition_variable fallback_;
public:
  DeadlineWake() = default;
  DeadlineWake(const DeadlineWake &) = delete;
  DeadlineWake &operator=(const DeadlineWake &) = delete;
  ~DeadlineWake() {
    if (timer_) CloseHandle(timer_);
    if (signal_) CloseHandle(signal_);
  }
  void notify_one() noexcept {
    if (signal_ && timer_) SetEvent(signal_);
    else fallback_.notify_one();
  }
  void wait_for(std::unique_lock<std::mutex> &lock, std::chrono::microseconds budget) {
    if (!signal_ || !timer_) {
      fallback_.wait_for(lock, budget);
      return;
    }
    LARGE_INTEGER due{};
    due.QuadPart = -10 * budget.count();
    const HANDLE handles[]{signal_, timer_};
    if (!SetWaitableTimer(timer_, &due, 0, nullptr, nullptr, FALSE)) {
      WaitForSingleObject(signal_, 2);
      return;
    }
    WaitForMultipleObjects(2, handles, FALSE, INFINITE);
  }
};
#else
using DeadlineWake = std::condition_variable;
#endif
class IngressHandoff {
  std::array<IngressBlock, ingress_capacity> rows_{};
  std::mutex mutex_;
  std::size_t first_{}, size_{};

public:
  DeadlineWake wake;
  std::atomic<std::uint64_t> oversized{}, contended{}, full{}, retired{};
  // Sample the grant before testing emptiness. A block racing this read is
  // either still queued or carries at least this generation on the next pop.
  std::uint64_t drained_loss(const IngressFence &fence, std::uint64_t delivered) {
    const auto current = fence.loss_generation.load(std::memory_order_acquire);
    if (current == delivered) return delivered;
    std::lock_guard lock(mutex_);
    for (std::size_t i = 0; i < size_; ++i) {
      const auto &row = rows_[(first_ + i) % ingress_capacity];
      if (row.session == fence.session && row.grant == fence.grant && row.loss_generation < current)
        return delivered;
    }
    return current;
  }
  bool push(const std::shared_ptr<IngressFence> &fence,
            std::span<const std::uint32_t> words, std::int64_t source_ns,
            std::uint64_t arrival_us) noexcept {
    if (!fence->live.load(std::memory_order_acquire) || fence->fault.load() ||
        arrival_us >= fence->expires_us.load(std::memory_order_acquire)) {
      ++retired;
      return false;
    }
    if (words.empty() || words.size() > maximum_ingress_words) {
      ++oversized;
      ++fence->loss_generation;
      return false;
    }
    std::unique_lock lock(mutex_, std::try_to_lock);
    if (!lock.owns_lock()) {
      ++contended;
      ++fence->loss_generation;
      return false;
    }
    if (!fence->live.load(std::memory_order_acquire) || fence->fault.load() ||
        arrival_us >= fence->expires_us.load(std::memory_order_acquire)) {
      ++retired;
      return false;
    }
    if (size_ == ingress_capacity) {
      ++full;
      ++fence->loss_generation;
      return false;
    }
    auto &row = rows_[(first_ + size_) % ingress_capacity];
    row.session = fence->session;
    row.grant = fence->grant;
    row.count = static_cast<std::uint32_t>(words.size());
    row.source_timestamp_ns = source_ns;
    row.arrival_us = arrival_us;
    row.loss_generation = fence->loss_generation.load();
    std::copy(words.begin(), words.end(), row.words.begin());
    ++size_;
    lock.unlock();
    wake.notify_one();
    return true;
  }
  bool pop(IngressBlock &destination) {
    std::lock_guard lock(mutex_);
    if (!size_)
      return false;
    const auto &row = rows_[first_];
    destination.session = row.session;
    destination.grant = row.grant;
    destination.count = row.count;
    destination.source_timestamp_ns = row.source_timestamp_ns;
    destination.arrival_us = row.arrival_us;
    destination.loss_generation = row.loss_generation;
    std::copy_n(row.words.begin(), row.count, destination.words.begin());
    first_ = (first_ + 1) % ingress_capacity;
    --size_;
    return true;
  }
};
} // namespace lemmings::companion
