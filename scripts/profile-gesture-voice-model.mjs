import { runModelTraceCampaign } from './ModelTraceCampaign.js';
import { generate, replay } from '../test/support/gesture-voice-model.js';

await runModelTraceCampaign({ schema:'gesture-voice-model/v1', failurePrefix:'mixed-model', entry:'scripts/profile-gesture-voice-model.mjs',
  sourceEntries:['test/support/gesture-voice-model.js'], defaultSteps:64, generate, replay,
  summarize:result=>({voices:result.voices,commits:result.commits,settled:result.settled}),
  scope:'Production macro owner and native oscillator backend, controlled AudioContext with delayed and repeated terminal callbacks. Same public IDs across executions. No device, PCM or hardware claim.' });
