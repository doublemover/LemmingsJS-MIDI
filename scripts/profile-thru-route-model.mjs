import { runModelTraceCampaign } from './ModelTraceCampaign.js';
import { generateThruTrace, replayThruTrace } from '../test/support/thru-route-model.js';

await runModelTraceCampaign({ schema: 'thru-route-model/v1', entry: 'scripts/profile-thru-route-model.mjs',
  failurePrefix: 'thru-model', sourceEntries: ['test/support/thru-route-model.js'],
  generate: generateThruTrace, replay: replayThruTrace, defaultSteps: 128, maximumSteps: 256,
  summarize: ({ starts, releases, controls, reentered }) => ({ starts, releases, controls, reentered }),
  scope: 'Production MIDI port owner and controlled outputs. Reentrant disable and Panic, controller traffic, source admission loss, duplicate gates and reused endpoint IDs.' });
