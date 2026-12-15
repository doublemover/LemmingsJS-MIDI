import { isSceneMacroAction } from './SceneMacroAction.js';
import { freezeData } from '../../../core/CanonicalData.js';

const performanceCommands = new Set(['stage', 'stageExit', 'stageGo', 'stageTakeOver', 'stagePlay', 'stagePause', 'scenes', 'stopOutput', 'panicOutput', 'transport', 'clearSolos', 'laneMixView',
  'performSceneMacro', 'beginMacroGesture', 'previewMacroGesture', 'finishMacroGesture', 'commitPerformedMacros', 'reconcileSoundPreview', 'cancelLearn',
  'openQuarryEcho', 'openCrossExcitation', 'openTravelColoration', 'openSpectralFreeze', 'openSympatheticMap', 'openRectangularMembrane', 'openPrelistenMonitor', 'openMasterCapture',
  'openReleaseGestures', 'performReleaseGesture', 'cancelReleaseGestures', 'openPhysicalJunctions', 'requestJunction', 'cancelJunctionRequest',
  'captureInterventionLayer', 'markCausalTake', 'rearmPhysicalMusic', 'retryDisplay', 'observe', 'disarmPhysicalFeedback', 'disarmCausalBranchFeedback',
  'cancelCausalWorkbench', 'cancelProjectPicker', 'cancelExportDelivery', 'discardExport', 'historyBusy', 'historyState', 'preferences']);
const mixFields = new Set(['gain', 'pan', 'mute', 'solo', 'instrumentControls']);
// Only an explicit browser action can transfer a performance. MIDI device
// selection and permissions stay with the ordinary output controls.
export function stageOutputState(output, transferring = false) {
  const lease = output?.performanceLease || output?.audio?.performanceLease;
  const browser = output?.selectedBackend === 'synth';
  const heldElsewhere = lease?.status === 'busy';
  const preparing = output?.status === 'starting' || lease?.status === 'requesting';
  const waiting = transferring || lease?.status === 'stopping' || preparing;
  const blocked = lease?.status === 'blocked' || lease?.status === 'disposed';
  const needsReview = heldElsewhere && !browser;
  const message = blocked ? 'Output release is unconfirmed. Review output before playing.' :
    waiting ? (lease?.status === 'owned' ? 'Preparing browser output' : 'Waiting for output release') :
      needsReview ? 'Another tab owns output. Exit Stage to review your MIDI destination.' :
        heldElsewhere ? (lease.reason === 'old-owner-stop-unconfirmed' ? 'Previous tab did not confirm release. Retry takeover.' : 'Another tab owns performance output.') : '';
  return { unavailable: blocked || waiting || heldElsewhere, canTakeOver: !waiting && browser && heldElsewhere, message };
}

export function createPerformanceStageSession({ canEnter = () => true, getIdentity, setPresentation, getCandidate = () => null, applyCandidate, cancelCandidate = async () => {}, onStatus = () => {} } = {}) {
  if (typeof getIdentity !== 'function' || typeof setPresentation !== 'function' || typeof applyCandidate !== 'function') throw new TypeError('Stage mode needs the current document and the existing prepared scene owner.');
  let active = false, disposed = false, enteringIdentity = null, applying = null, leaving = null;
  const state = () => freezeData({ schema: 'lemmings-performance-stage/v1', active, disposed, enteringIdentity, applying: !!applying,
    transitionPolicy: 'stopped-replacement', resumeChoice: 'paused;explicit-Play-required', prepared: getCandidate()?.prepared?.preflight?.sceneHash || null });
  const reject = () => { try { onStatus('Exit stage mode to change the score, world, file or routing configuration.'); } catch {} return false; };
  return Object.freeze({ state, active: () => active,
    enter() { if (disposed || active || applying || leaving) return false; if (!canEnter()) { try { onStatus('Finish the current world or authoring operation before entering stage mode.'); } catch {} return false; }
      enteringIdentity = getIdentity(); setPresentation(true); active = true; return state(); },
    permitsCommand(name, args = []) { if (!active) return true;
      if (name === 'operationalState' || name === 'expressionState') return true;
      if (name === 'recoverOperational') return ['play', 'exit-stage', 'discover'].includes(args[0]);
      if (!performanceCommands.has(name)) return false;
      return name !== 'transport' || args[0] && Object.getPrototypeOf(args[0]) === Object.prototype && Object.keys(args[0]).every(key => ['bpm', 'gameSpeed', 'speedMode', 'linked'].includes(key)); },
    permitsEdit(action) { return !active || isSceneMacroAction(action) || action?.type === 'procgen/lane' && action.patch && Object.getPrototypeOf(action.patch) === Object.prototype && Object.keys(action.patch).length > 0 && Object.keys(action.patch).every(key => mixFields.has(key)); },
    reject,
    async go() { const candidate = getCandidate(); if (!active || disposed || applying || candidate?.canApply !== true || !candidate?.prepared || candidate.phase !== 'ready') { try { onStatus('Prepare the exact NEXT scene against the current document before GO.'); } catch {} return false; }
      const controller = new AbortController();
      applying = controller;
      const current = () => {
        if (controller.signal.aborted || applying !== controller || disposed || !active) return false;
        const latest = getCandidate()?.prepared;
        return !!latest && latest.operationId === candidate.prepared.operationId &&
          latest.preflight.sceneHash === candidate.prepared.preflight.sceneHash;
      };
      try {
        const result = await applyCandidate({ signal: controller.signal, isCurrent: current });
        if (disposed || !active || controller.signal.aborted) return false;
        if (result.status === 'committed') {
          enteringIdentity = getIdentity();
          try { onStatus('NEXT loaded as a stopped replacement. Press Play explicitly to continue.'); } catch {}
        }
        return result;
      } finally { if (applying === controller) applying = null; }
    },
    exit() {
      if (leaving) return leaving;
      if (!active) return Promise.resolve(false);
      active = false; enteringIdentity = null; applying?.abort();
      leaving = Promise.resolve().then(cancelCandidate).then(state).finally(() => { leaving = null; });
      setPresentation(false);
      return leaving;
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      if (active || leaving) await this.exit();
      else await cancelCandidate();
    }
  });
}
