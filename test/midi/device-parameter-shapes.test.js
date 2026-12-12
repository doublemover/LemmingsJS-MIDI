import assert from 'node:assert/strict';
import { normalizeDeviceParameters, normalizeControllerMap, encodeDeviceParameter, mapDeviceParameterSource } from '../../js/midi/native/DeviceParameter.js';

const defaults = { resource: 'AllCtrlList', revision: 9 };
const row = { title: 'Attack', channel: 1, ctrlType: 'rpn', ctrlIndex: [1,2], unit: 's' };
const address = { group: 13, channel: 5, protocol: 'midi2' };
const map = { inputMinimum: 0, inputMaximum: 1, curve: 'linear', exponent: 2, smoothingMs: 0, deadband: 0, pickup: false, source: 'velocity01' };
const [parameter] = normalizeDeviceParameters([row], defaults);

describe('device parameter semantics', () => {
  it('retains full bipolar precision, seconds, advertised enumerations and read-only meters', () => {
    const [pitch, meter, articulation] = normalizeDeviceParameters([
      { title: 'Pitch', channel: 1, ctrlType: 'pBend' },
      { ...row, title: 'Meter', recognize: 'none', unit: undefined },
      { ...row, title: 'Articulation', ctrlIndex: [1,3], typeHint: 'valueSelect', ctrlMapId: 'style' }
    ], { ...defaults, mapValues: new Map([['style', normalizeControllerMap([{ title: 'Muted', value: 0xffffffff }, { title: 'Open', value: 0 }])]]) });
    assert.equal(pitch.bipolar, true); assert.equal(meter.writable, false); assert.equal(meter.unit, null);
    for (const value of [0,1,0x7fffffff,0x80000000,0x80000001,0xffffffff])
      assert.deepEqual(encodeDeviceParameter(pitch,address,{ value }), [0x4de50000, value]);
    assert.throws(() => encodeDeviceParameter(meter, address, { value: 0 }));
    assert.throws(() => encodeDeviceParameter(articulation, address, { value: 32 }));
    assert.throws(() => encodeDeviceParameter(parameter, { ...address, protocol: 'midi1-in-ump', group: 16 }, { value: 0 }));
    assert.equal(parameter.unit, 's');
    const values = [0,0.5,1].map(velocity01 => mapDeviceParameterSource(parameter, { ...map, curve: 'logarithmic' }, { velocity01 }, {}, 0, { revision: 1 }));
    assert.deepEqual(values, [0,Math.round(Math.log((1 + Math.exp(2)) / 2) / 2 * 0xffffffff),0xffffffff]);
  });
  it('rejects absent and out-of-range maps, invisible labels and invalid defaults', () => {
    for (const patch of [{ typeHint: 'valueSelect', ctrlMapId: 'missing' }, { title: '   ' }, { title: 'Pan\u202e' },
      { minMax: [10,15], default: 16 }, { title: 'Line\nBreak' }]) {
      assert.throws(() => normalizeDeviceParameters([{ ...row, ...patch }], defaults));
    }
    const mapped = { ...row, typeHint: 'valueSelect', ctrlMapId: 'style', minMax: [20,30] };
    assert.throws(() => normalizeDeviceParameters([mapped], { ...defaults, mapValues: new Map([['style', [{ title: 'low', value: 19 }]]]) }));
  });
  it('starts pickup at the newly observed control without easing back toward stale data', () => {
    const state = {}, mapping = { ...map, pickup: true, smoothingMs: 200, deadband: 0.001 };
    const send = (velocity01, time, revision, value) => mapDeviceParameterSource(parameter, mapping, { velocity01 }, state, time, { revision, known: true, value });
    assert.equal(send(0, 1000, 1, 0), 0);
    assert.equal(send(1, 2000, 2, 0xffffffff), 0xffffffff);
    assert.equal(send(0, 1500, 2, 0xffffffff), null);
    assert.equal(state.targetMicroseconds, 2000);
    assert.equal(send(1, 3000, 2, 0xffffffff), null);
  });
});
