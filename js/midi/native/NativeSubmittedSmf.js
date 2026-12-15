import { lowerMidi2ChannelVoice } from '../protocol/MidiProtocolLowering.js';
import { decodeUmpPacket } from '../protocol/UmpPacketCodec.js';

// The caller already selected one grant/group and mapped SDK call times to
// 60 BPM. Keep a single ordered performance track alongside the tempo track.
export async function encodeNativeSubmittedSmf(sequence, group, ppq, pulse) {
  const count = sequence.ticks.length;
  if (!Number.isInteger(group) || group < 0 || group > 15 || ppq !== 30000 || count < 2 || count > 65537) throw new Error('Invalid submitted SMF scope');
  const bytes = new Uint8Array(64 + count * 24), header = new DataView(bytes.buffer);
  bytes.set([77,84,104,100,0,0,0,6,0,1,0,2,ppq >> 8,ppq & 255,77,84,114,107,0,0,0,11,
    0,255,81,3,15,66,64,0,255,47,0,77,84,114,107,0,0,0,0]);
  const policy = { groupMap: { [group]: 'preserve' }, pitchPolicy: 'round', attributePolicy: 'omit' };
  const protocols = new Uint8Array(16), addresses = new Map(), occupied = new Set(), losses = new Map(), examples = [];
  let position = 41, prior = 0, messages = 0, omitted = 0, totalLosses = 0;
  const loss = (index, field, reason) => {
    const key = field + '/' + reason;
    losses.set(key, (losses.get(key) || 0) + 1); totalLosses++;
    if (examples.length < 128) examples.push({ sequenceIndex: index, field, reason });
  };
  const delta = tick => {
    const value = tick - prior;
    if (!Number.isSafeInteger(value) || value < 0 || value > 0x0fffffff) throw new Error('Submitted SMF time gap exceeds one MIDI delta');
    prior = tick;
    if (value >= 2097152) bytes[position++] = 128 | (value >>> 21);
    if (value >= 16384) bytes[position++] = 128 | ((value >>> 14) & 127);
    if (value >= 128) bytes[position++] = 128 | ((value >>> 7) & 127);
    bytes[position++] = value & 127;
  };
  // Index zero is the derived tempo already written to the conductor track.
  for (let index = 1; index < count; index++) {
    if (index % 512 === 0) await pulse();
    const words = Array.from(sequence.words.subarray(sequence.offsets[index], sequence.offsets[index + 1]));
    const packet = decodeUmpPacket(words);
    if (packet.group !== group) throw new Error('Submitted SMF cannot combine groups');
    if (packet.kind === 'flex-data') { loss(index, 'flex', 'unsupported-metadata'); omitted++; continue; }
    const protocol = words[0] >>> 28, channel = words[0] >>> 16 & 15, opcode = words[0] >>> 20 & 15;
    if (!packet.known || ![2, 4].includes(protocol)) throw new Error('Invalid submitted SMF message');
    if (protocols[channel] && protocols[channel] !== protocol) throw new Error('Mixed MIDI protocols would share a compatibility channel');
    protocols[channel] = protocol;
    const key = channel * 128 + (words[0] >>> 8 & 127), ownedAddress = addresses.get(key);
    const begin = opcode === 9 && (protocol === 4 || packet.data[1] > 0), end = opcode === 8 || opcode === 9 && !begin;
    let data;
    if (protocol === 2) data = [[words[0] >>> 16 & 255, ...packet.data]];
    else {
      const plan = lowerMidi2ChannelVoice(words, policy, { ownedAddress });
      if (!plan.ok) {
        if (begin || end) throw new Error('Cannot preserve submitted note ownership in SMF (' + plan.reason + ')');
        loss(index, 'controller', plan.reason); omitted++; continue;
      }
      for (const item of plan.losses) loss(index, item.field, item.reason);
      if (end && (words[0] & 255) === 3) loss(index, 'attribute', 'release-pitch-attribute-omitted');
      data = plan.messages;
    }
    if (begin) {
      const note = data[0][1], destination = channel * 128 + note;
      if (ownedAddress || occupied.has(destination)) throw new Error('Overlapping submitted notes would collide in SMF. Save the original Clip instead.');
      addresses.set(key, { channel: channel + 1, note }); occupied.add(destination);
    } else if (end) {
      if (!ownedAddress) throw new Error('Submitted SMF starts with an unowned release');
      occupied.delete(channel * 128 + ownedAddress.note); addresses.delete(key);
    }
    for (const message of data) {
      delta(sequence.ticks[index]); bytes.set(message, position); position += message.length; messages++;
    }
  }
  if (addresses.size || !messages) throw new Error('Submitted SMF requires a nonempty, closed note range');
  delta(sequence.ticks[count - 1]); bytes.set([255,47,0], position); position += 3;
  header.setUint32(37, position - 41);
  return { bytes: bytes.slice(0, position), report: { format: 1, tracks: 2, ppq, tempoUs: 1000000, messages, omitted, totalLosses,
    lossCounts: Object.fromEntries(losses), examples, truncatedExamples: totalLosses - examples.length,
    mapping: 'one-selected-group-preserve-channels-reject-collisions', policy: 'round-pitch-omit-unsupported-controls-no-shared-bend' } };
}
