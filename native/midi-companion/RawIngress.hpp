#pragma once
#include "IngressHandoff.hpp"
#include <libremidi/libremidi.hpp>

namespace lemmings::companion {
// A backend may invoke overlapping callbacks. Only the bounded handoff
// executes there. Framing, permission checks and delivery run on the owner.
template<class Clock>
libremidi::ump_input_configuration raw_ingress(
    const std::shared_ptr<IngressFence> &fence,
    const std::shared_ptr<IngressHandoff> &handoff, Clock now) {
  libremidi::ump_input_configuration configuration;
  configuration.ignore_sysex = false;
  configuration.ignore_timing = false;
  configuration.ignore_sensing = false;
  configuration.midi1_channel_events_to_midi2 = false;
  configuration.timestamps = libremidi::timestamp_mode::SystemMonotonic;
  configuration.on_message = {};
  configuration.on_raw_data = [fence, handoff, now](
      std::span<const std::uint32_t> words, libremidi::timestamp time) {
    handoff->push(fence, words, time, now());
  };
  configuration.on_error = [fence](auto &&...) { fence->fault = true; };
  configuration.on_warning = configuration.on_error;
  return configuration;
}
} // namespace lemmings::companion
