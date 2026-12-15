#pragma once
#include <bit>
#include <cstdint>
#include <libremidi/libremidi.hpp>
#include <string_view>

#if defined(LIBREMIDI_COREMIDI) && !defined(LEMMINGS_BRIDGE_PROBE)
#include <CoreMIDI/CoreMIDI.h>
#endif
#if defined(LIBREMIDI_ALSA) && !defined(LEMMINGS_BRIDGE_PROBE)
#include <libremidi/backends/linux/alsa.hpp>
#endif

namespace lemmings::companion {
struct EndpointProtocol {
  std::string_view source{"unknown"}, protocol{"unknown"};
  unsigned group{};
  bool operator==(const EndpointProtocol &) const = default;
};

constexpr EndpointProtocol alsa_protocol(int version, int group) {
  if (group < 0 || group > 16 || version < 0 || version > 2) return {};
  return {"alsa-sequencer-client",
          version == 0 ? "legacy-midi1" : version == 1 ? "midi1-in-ump" : "midi2",
          static_cast<unsigned>(group)};
}

constexpr EndpointProtocol core_protocol(int protocol) {
  if (protocol != 1 && protocol != 2) return {};
  return {"coremidi-endpoint", protocol == 1 ? "midi1" : "midi2", 0};
}

static_assert(alsa_protocol(0, 16).protocol == "legacy-midi1");
static_assert(alsa_protocol(1, 1).protocol == "midi1-in-ump");
static_assert(alsa_protocol(2, 0).group == 0);
static_assert(alsa_protocol(2, 17) == EndpointProtocol{});
static_assert(core_protocol(1).protocol == "midi1");
static_assert(core_protocol(2).protocol == "midi2");
static_assert(core_protocol(0) == EndpointProtocol{});

class EndpointProtocolReader {
#if defined(LIBREMIDI_ALSA) && LIBREMIDI_ALSA_HAS_UMP && !defined(LEMMINGS_BRIDGE_PROBE)
  snd_seq_t *query_{};
  EndpointProtocol alsa(std::uint64_t handle) {
    const auto &snd = libremidi::libasound::instance();
    if (!snd.available || !snd.seq.available) return {};
    static const auto version = snd.library.symbol<int (*)(const snd_seq_client_info_t *)>(
        "snd_seq_client_info_get_midi_version");
    static const auto group = snd.library.symbol<int (*)(const snd_seq_port_info_t *)>(
        "snd_seq_port_info_get_ump_group");
    if (!version || !group) return {};
    // The observer owns a separate polling thread. Never borrow its handle.
    if (!query_) {
      snd_seq_t *client{};
      if (snd.seq.open(&client, "default", SND_SEQ_OPEN_DUPLEX, SND_SEQ_NONBLOCK) < 0)
        return {};
      query_ = client;
    }
    const auto client_id = static_cast<int>(handle & 0xffffffffu);
    const auto port_id = static_cast<int>(handle >> 32);
    snd_seq_client_info_t *client{};
    snd_seq_port_info_t *port{};
    snd_seq_client_info_alloca(&client);
    snd_seq_port_info_alloca(&port);
    if (snd.seq.get_any_client_info(query_, client_id, client) < 0 ||
        snd.seq.get_any_port_info(query_, client_id, port_id, port) < 0)
      return {};
    return alsa_protocol(version(client), group(port));
  }
#endif
public:
  EndpointProtocolReader() = default;
  EndpointProtocolReader(const EndpointProtocolReader &) = delete;
  EndpointProtocolReader &operator=(const EndpointProtocolReader &) = delete;
  ~EndpointProtocolReader() { reset(); }

  void reset() {
#if defined(LIBREMIDI_ALSA) && LIBREMIDI_ALSA_HAS_UMP && !defined(LEMMINGS_BRIDGE_PROBE)
    if (query_) libremidi::libasound::instance().seq.close(query_);
    query_ = nullptr;
#endif
  }

  EndpointProtocol read([[maybe_unused]] libremidi::API api,
                        [[maybe_unused]] std::uint64_t handle,
                        [[maybe_unused]] bool input) {
#if defined(LIBREMIDI_COREMIDI) && !defined(LEMMINGS_BRIDGE_PROBE)
    if (api == libremidi::API::COREMIDI_UMP) {
      if (__builtin_available(macOS 11.0, *)) {
        MIDIObjectRef object{};
        MIDIObjectType type{};
        const auto uid = std::bit_cast<std::int32_t>(static_cast<std::uint32_t>(handle));
        SInt32 protocol{};
        if (uid && MIDIObjectFindByUniqueID(uid, &object, &type) == noErr && object &&
            type == (input ? kMIDIObjectType_Source : kMIDIObjectType_Destination) &&
            MIDIObjectGetIntegerProperty(object, kMIDIPropertyProtocolID, &protocol) == noErr)
          return core_protocol(protocol);
      }
    }
#endif
#if defined(LIBREMIDI_ALSA) && LIBREMIDI_ALSA_HAS_UMP && !defined(LEMMINGS_BRIDGE_PROBE)
    if (api == libremidi::API::ALSA_SEQ_UMP) return alsa(handle);
#endif
    return {};
  }
};
} // namespace lemmings::companion
