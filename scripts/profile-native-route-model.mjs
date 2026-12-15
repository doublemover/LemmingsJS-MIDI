import { runModelTraceCampaign } from './ModelTraceCampaign.js';
import { generateNativeRouteTrace, replayNativeRouteTrace } from '../test/support/native-route-model.js';
await runModelTraceCampaign({ schema: 'native-route-model/v1', entry: 'scripts/profile-native-route-model.mjs',
  failurePrefix: 'native-model', sourceEntries: ['test/support/native-route-model.js'],
  generate: generateNativeRouteTrace, replay: replayNativeRouteTrace, defaultSteps: 96, maximumSteps: 256,
  summarize: ({ retired, reused, late }) => ({ retired, reused, late }),
  scope: 'Production native route owner, controlled port loss, grant reuse and reordered asynchronous cleanup. No platform transport.' });
