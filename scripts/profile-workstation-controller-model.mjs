import { runModelTraceCampaign } from './ModelTraceCampaign.js';
import { generateControllerTrace, replayControllerTrace } from '../test/support/workstation-controller-model.js';
await runModelTraceCampaign({ schema: 'workstation-controller-model-campaign/v5', failurePrefix: 'controller-model', entry: 'scripts/profile-workstation-controller-model.mjs',
  sourceEntries: ['test/support/workstation-controller-model.js'], defaultSteps: 48, maximumSteps: 128, maxSourceFiles: 2048,
  generate: generateControllerTrace, replay: replayControllerTrace, summarize: result => ({ completeInTrace: result.complete, publishedDocuments: result.documents, acceptedDocumentGenerations: result.generations, acceptedImports: result.acceptedImports,
    thruTransitions: result.observations.filter(step => step.thru).length, controllerPackets: result.trace.filter(cmd => cmd.kind === 'controller').length,
    recordingTransitions: result.observations.filter(step => step.recording).length,
    incompleteWindow: result.observations.some(step => step.incomplete),
    recordingRefusals: result.trace.filter((command, index) => command.kind === 'arm-recording' && !result.observations[index + 1].recording).length }),
  scope: 'Actual workstation controller with explicit controlled view/storage/runtime adapters and independent document/history/save/transport reference. Covers held import reads and reversed completion, stale edited/imported/New/disposed owners, parse/read/restart/presentation refusal, captured finalizing writes, explicit pause, MIDI arm/stop/clear, Thru, controller packets and held input across document replacement, undo/redo, hidden/page-cache/freeze transitions, denied hidden Play and teardown; not native device, naming/quiescence, UMP/Active Sensing or exhaustive phase qualification.' });
