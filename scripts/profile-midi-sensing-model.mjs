import { runModelTraceCampaign } from './ModelTraceCampaign.js';
import { generateSensingTrace, replaySensingTrace } from '../test/support/midi-sensing-model.js';

await runModelTraceCampaign({schema:'midi-sensing-model/v1',failurePrefix:'sensing-model',entry:'scripts/profile-midi-sensing-model.mjs',
  sourceEntries:['test/support/midi-sensing-model.js'],defaultSteps:128,maximumSteps:256,
  generate:generateSensingTrace,replay:replaySensingTrace,summarize:({received,expiredCount,gaps,epoch})=>({received,expiredCount,gaps,epoch}),
  scope:'Production input liveness with an injected monotonic clock and explicit observations. No physical MIDI port or browser driver timing claim.'});
