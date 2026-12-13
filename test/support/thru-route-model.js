import assert from 'node:assert/strict';
import { createProcgenMidiPorts } from '../../js/app/procgen/workstation/ProcgenMidiPorts.js';

const actions = ['on', 'on', 'off', 'zero', 'thru-off', 'thru-on', 'controller', 'replace-input',
  'old-input', 'deny', 'permit', 'replace-output', 'panic', 'monitor-off', 'send-off', 'monitor-panic', 'send-panic'];
export function generateThruTrace(seed, { steps = 128 } = {}) {
  let x = seed || 1;
  const next = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return x >>> 0; };
  return Array.from({ length: steps }, () => ({ kind: actions[next() % actions.length], note: 60 + next() % 3 }));
}

export async function replayThruTrace(trace, { checkBudget = () => {} } = {}) {
  if (!Array.isArray(trace) || !trace.length || trace.length > 256) return { valid: false };
  let ports, now = 0, step = 0, permitted = true, thru = true, epoch = 1, route = 1, hook = null;
  let starts = 0, releases = 0, controls = 0, reentered = 0;
  const held = new Map(), sent = [], observations = [];
  const boundary = stage => {
    if (!hook?.startsWith(stage + '-')) return;
    const action = hook; hook = null; reentered++;
    if (action.endsWith('-off')) ports.configure({ thru: false }); else ports.panic();
  };
  const output = version => ({ id: 'same-output', state: 'connected', send(data) {
    sent.push([version, ...data]);
    if (data[0] === 0x90 && data[2]) boundary('send');
    return true;
  } });
  const transport = { getState: () => ({ beat: 0, bpm: 120 }), receiveMidi() {}, panic() {} };
  ports = createProcgenMidiPorts({ now: () => now, transport, canActivateInput: () => permitted, onMonitor: () => boundary('monitor') });
  ports.setInput({ id: 'same-input' }); ports.setNoteOutput(output(route)); ports.configure({ thru: true });
  const sorted = rows => rows.map(row => row.join('/')).sort();
  try {
    for (const cmd of trace) {
      checkBudget();
      if (!cmd || !actions.includes(cmd.kind) || ![60, 61, 62].includes(cmd.note)) return { valid: false };
      now += 200; sent.length = 0;
      const expected = [], { kind, note } = cmd;
      const drain = () => {
        for (const [key, count] of held) for (let i = 0; i < count; i++) expected.push([route, 128, key, 0]);
        held.clear();
      };
      if (kind === 'permit') permitted = true;
      else if (kind === 'deny') { permitted = false; ports.configure({ thru: false }); drain(); thru = false; }
      else if (kind === 'replace-input') {
        permitted = true; ports.setInput({ id: 'same-input' }); drain(); epoch++;
      } else if (kind === 'replace-output') { drain(); ports.setNoteOutput(output(++route), { rearm: true }); }
      else if (kind === 'thru-off' || kind === 'thru-on') {
        thru = kind === 'thru-on'; ports.configure({ thru }); if (!thru) drain();
      } else if (kind === 'panic') { ports.panic(); drain(); }
      else if (kind === 'old-input') {
        ports.receiveMidi([144, note, 64], now, { connectionEpoch: epoch - 1, sourceRoute: 'same-input' });
      } else {
        hook = kind;
        const off = kind === 'off' || kind === 'zero';
        const packet = kind === 'controller' ? [176, 74, 65] : kind === 'off' ? [128, note, 0] : [144, note, off ? 0 : 64];
        if (permitted && kind.startsWith('monitor-')) {
          drain(); if (kind.endsWith('-off')) thru = false;
        } else if (permitted && thru) {
          const count = held.get(note) || 0;
          if (kind === 'controller') { expected.push([route, ...packet]); controls++; }
          else if (!off) {
            expected.push([route, ...packet]); starts++; held.set(note, count + 1);
            if (kind.startsWith('send-')) { drain(); if (kind.endsWith('-off')) thru = false; }
          } else if (count) {
            expected.push([route, ...packet]);
            if (count === 1) held.delete(note); else held.set(note, count - 1);
          }
        }
        ports.receiveMidi(packet, now); hook = null;
      }
      await Promise.resolve();
      const actual = ports.getState();
      observations.push({ step, kind, expected, sent: [...sent], gates: actual.thruGates });
      assert.deepEqual(sorted(sent), sorted(expected), 'thru-model:submitted-bytes');
      assert.equal(actual.thruGates, held.size, 'thru-model:gate-ownership');
      assert.equal(actual.thru, thru, 'thru-model:enabled');
      releases += expected.filter(row => row[1] === 128 || row[1] === 144 && row[3] === 0).length;
      step++;
    }
    const pending = [];
    for (const [note, count] of held) for (let i = 0; i < count; i++) pending.push([route, 128, note, 0]);
    sent.length = 0;
    const retirement = ports.dispose();
    assert.equal(ports.dispose(), retirement, 'thru-model:idempotent-disposal');
    await retirement.completion;
    assert.deepEqual(sorted(sent), sorted(pending), 'thru-model:dispose-gates');
    releases += pending.length;
    assert.equal(releases, starts, 'thru-model:gate-balance');
    return { valid: true, transitions: step, starts, releases, controls, reentered };
  } catch (error) {
    error.modelTrace = trace.slice(0, step + 1); error.modelObservations = observations; throw error;
  } finally {
    const retired = ports.dispose(); await retired.completion;
    assert.equal(retired.outcome, 'complete', 'thru-model:retirement');
  }
}
