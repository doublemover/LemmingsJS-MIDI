import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createProcgenSessionStorage as createStorage } from '../js/app/procgen/workstation/ProcgenSessionStorage.js';
import { setup } from './helpers/workstation-fixture.js';
import { historicalSchedules, replayHistoricalSchedule } from './support/historical-lifecycle.js';

const historical = JSON.parse(readFileSync(new URL('../docs/validation/historical-lifecycle.json', import.meta.url)));
const expected = {
  983: { signature: null, replaced: false },
  984: { signature: null, before: 81, after: 81 },
  1048: { signature: null, replaced: true, playing: false },
  1007: { signature: null, opens: 2 }
};

describe('historical workstation lifecycle counterexamples', () => {
  for (const { issue, signature, commands } of historicalSchedules) {
    it('retires the minimized failure for #' + issue, async () => {
      const match = historical.cases.find(row => row.issue === issue);
      assert.deepEqual(match.commands, commands);
      assert.equal(match.observed.signature, signature);
      assert.ok(match.minimal.length > 0 && match.minimal.length < commands.length);
      for (const trace of [commands, match.minimal]) {
        assert.deepEqual(await replayHistoricalSchedule({ createStorage, setup }, issue, trace), expected[issue]);
      }
    });
  }
});
