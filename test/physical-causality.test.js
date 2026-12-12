import { loadProcgenMasks } from '../scripts/bench-procgen-lanes.js';
import { compareBuilderCausality } from './helpers/physicalCausality.js';

describe('physical causality counterexamples', () => {
  it('keeps both actual builders, original time, checkpoint continuation and balanced ownership under output failure', async () => {
    compareBuilderCausality(await loadProcgenMasks());
  });
});
