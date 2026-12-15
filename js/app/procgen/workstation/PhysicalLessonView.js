import { createPhysicalLessonSession } from './PhysicalLessonSession.js';
import { createPhysicalLessonProgress } from './PhysicalLessonProgress.js';
import { createProcgenRetirementScope } from '../ProcgenRetirement.js';

export function createPhysicalLessonView({ document, window, definitions, loadScene, cancelLoad = async () => {}, onStatus = () => {} } = {}) {
  if (!document?.createElement || !Array.isArray(definitions) || !definitions.length || definitions.length > 32 || typeof loadScene !== 'function') throw new TypeError('Lesson view needs installed definitions and the existing scene publication owner.');
  const retirement = createProcgenRetirementScope(), listeners = []; let disposed = false, serial = 0, active = null, index = 0, navigation = Promise.resolve(), previousFocus = null;
  const node = (tag, text) => { const value = document.createElement(tag); if (text != null) value.textContent = text; return value; };
  const root = node('section'), title = node('h2'), prompt = node('p'), instructions = node('p'), hint = node('details'), hintTitle = node('summary', 'Hint'), hintText = node('p'), evidence = node('output'), status = node('p'), actions = node('div');
  root.hidden = true; root.className = 'studio-physical-lesson'; root.setAttribute('aria-label', 'Learn physical music'); evidence.setAttribute('role', 'status'); status.setAttribute('role', 'status'); hint.append(hintTitle, hintText);
  const predictionLabel = node('label', 'Your prediction (written or dictated)'), prediction = node('textarea'); prediction.maxLength = 512; prediction.rows = 2; prediction.setAttribute('aria-label', 'Your prediction'); predictionLabel.append(prediction);
  const say = text => { if (disposed) return; status.textContent = text; try { onStatus(text); } catch {} };
  let storage = null; try { storage = window?.localStorage || null; } catch {}
  const progress = createPhysicalLessonProgress({ storage });
  const session = createPhysicalLessonSession({ progress, onState: () => refresh() });
  const button = (text, handler) => { const value = node('button', text); value.type = 'button'; const run = () => { if (disposed || root.hidden || value.disabled) return; try { Promise.resolve(handler()).catch(error => say(error.message)); } catch (error) { say(error.message); } }; value.addEventListener('click', run); listeners.push(() => value.removeEventListener('click', run)); actions.append(value); return value; };
  const hide = () => { root.hidden = true; const target = previousFocus; previousFocus = null; if (target?.isConnected) target.focus?.({ preventScroll: true }); };
  const stop = () => {
    const request = ++serial;
    active?.controller.abort(new Error('Lesson navigation canceled this preparation.'));
    navigation = navigation.then(cancelLoad).catch(error => { if (serial === request && !root.hidden) say(error.message); });
  };
  const load = async reference => {
    if (active || disposed) return; const operation = { controller: new AbortController(), serial: ++serial, promise: null }; active = operation; status.textContent = ''; refresh();
    operation.promise = (async () => {
      await navigation; operation.controller.signal.throwIfAborted();
      const actual = await loadScene(reference, { signal: operation.controller.signal }); operation.controller.signal.throwIfAborted();
      if (disposed || serial !== operation.serial) return;
      if (!session.bindScene(actual)) {
        say(session.state().reason || 'The loaded scene cannot be graded. Reload the empty control.');
        return;
      }
      say('Loaded paused. Use Play to observe the physical cause. The lesson leaves audio under your control.');
    })().catch(error => { if (!operation.controller.signal.aborted && serial === operation.serial) say(error.message); }).finally(() => { if (active === operation) active = null; refresh(); });
    return operation.promise;
  };
  const control = button('Load empty control', () => load(definitions[index].zeroNoteScene));
  const setup = button('Load lesson setup', () => load(definitions[index].setupScene));
  const commitPrediction = button('Keep prediction · observe baseline', () => session.predict(prediction.value));
  const heard = button('I heard the difference · self report', () => session.reportHearing());
  const reset = button('Reset attempt', async () => { if (active) return; session.reset(); prediction.value = ''; await load(definitions[index].zeroNoteScene); });
  const choose = next => { stop(); index = next; status.textContent = ''; prediction.value = ''; session.select(definitions[index]); };
  const back = button('Back', () => { if (index > 0) choose(index - 1); });
  const skip = button('Skip · explore freely', () => { stop(); progress.dismiss(definitions[index].id, definitions[index].version); session.skip(); say('Skipped without a completion grade. This preference is saved separately from your project.'); hide(); });
  button('Reset saved lesson progress', () => { progress.reset(); refresh(); say('Saved lesson completion and dismissal preferences cleared. The current project and active attempt are unchanged.'); });
  const next = button('Next lesson', () => { if (index + 1 < definitions.length) choose(index + 1); });
  button('Close lessons', () => { stop(); session.suspend(); hide(); });
  function refresh() {
    if (disposed) return; const state = session.state(), definition = state.definition; if (!definition) return;
    title.setAttribute('data-lesson-id', definition.id);
    title.textContent = (index + 1) + '/' + definitions.length + ' · ' + definition.title; hintText.textContent = definition.hint;
    const captions = { 'load-zero-control': 'Load the empty control, then explicitly Play. A complete actor-free batch must produce no onset.', 'observe-zero-control': 'Observe the empty world. No actor means no physical onset; a display or transport tick is not a cause.', 'load-setup': 'The empty control passed. Load the exact lesson setup, which starts paused.', predict: definition.prediction, 'observe-baseline': 'Use Play to observe the unchanged physical baseline. Then pause before the intervention.', 'perform-intervention': definition.intervention, 'perform-timbre': 'Keep the observed formation policy. Change BRIGHTNESS through the existing sound controls, then explicitly release a later attack.', 'perform-echo': definition.intervention, 'echo-held': 'Hold THROW over a fresh source-linked physical arrival. The accepted control alone does not prove audible echo.', 'observe-echo-tail': 'The send returned to zero SPACE. Observe a later complete physical batch with no new onset; stored echo state is separate from semantic notes.', 'remove-striker': definition.intervention, 'prepare-memory': definition.intervention, 'predict-memory': 'The saved source and signed-axis mapping are pinned. Predict the next source region before releasing a fresh finite actor.', 'observe-memory-outbound': 'Observe at least 16 actual signed world pixels from one fresh owned voice.', 'await-memory-rest': 'Observe the actor at the steel stop. A complete unchanged-position tick with no committed motion is required.', 'observe-memory-return': 'The same actor must return on its original held voice. Existing body decay is separate from new source travel.', 'prepare-fossil': definition.intervention, 'observe-fossil-contacts': 'The original contact is linked to the saved material. Perform two new physical pickup crossings; baked transients are not additional semantic notes.', 'keep-sound': definition.intervention, 'await-project-save': 'The kept fork is applied. Save a named project through the ordinary Save control.', 'await-project-reopen': 'Reopen the exact saved project revision through Load. Its effective patch must remain pinned.', 'predict-next-contact': 'The exact patch survived reopen. Predict the next real contact before explicitly continuing.', 'observe-next-contact': 'Continue the actual world or release a fresh finite entrant; waiting alone cannot manufacture a contact.', 'physical-evidence-observed': 'The declared physical difference was observed. Sound acceptance and reported hearing remain separate.', 'reset-required': 'This attempt cannot be graded. Reset to the exact empty control; your current world stays playable.', skipped: 'Free exploration; this lesson was skipped.', closed: 'Lessons closed.' };
    prompt.textContent = captions[state.phase] || state.phase; instructions.textContent = definition.expectedMusicalDifference + ' ' + definition.audibleEvidence +
      (typeof (window?.AudioContext || window?.webkitAudioContext) === 'function' ? '' :
        ' Browser audio is unavailable. Follow the visual evidence below. Hearing stays unverified.');
    evidence.textContent = [state.reason, 'Baseline causes: ' + state.baseline.length + '; changed causes: ' + state.changed.length + '.', 'Physical evidence: ' + (state.physicalObserved ? 'observed' : 'pending') + '. Sound accepted: ' + (state.soundAccepted ? 'yes' : 'unverified') + '. Hearing: ' + (state.reportedHearing ? 'reported by you' : 'unverified') + '.', state.priorProgress ? 'A previous completed attempt is saved separately; this attempt still requires its own evidence.' : null, state.journey ? state.journey.summary || 'Fork kept: ' + state.journey.forkKept + '; project saved: ' + state.journey.projectSaved + '; exact reopen: ' + state.journey.exactProjectReopened + '.' : null, state.persistence].filter(Boolean).join(' ');
    const busy = !!active; control.disabled = busy || !['load-zero-control', 'reset-required'].includes(state.phase); setup.disabled = busy || state.phase !== 'load-setup'; prediction.disabled = commitPrediction.disabled = busy || !['predict', 'predict-next-contact', 'predict-memory'].includes(state.phase); predictionLabel.hidden = !['predict', 'predict-next-contact', 'predict-memory'].includes(state.phase);
    heard.disabled = busy || !state.physicalObserved || !state.soundAccepted || state.reportedHearing; reset.disabled = busy; back.disabled = index === 0; next.disabled = index + 1 >= definitions.length; skip.disabled = state.phase === 'skipped';
  }
  root.append(title, prompt, predictionLabel, instructions, hint, evidence, actions, status); (document.getElementById('procgenPresentationRoot') || document.body).append(root);
  return Object.freeze({
    usesBodyEvidence() { return !disposed && !root.hidden && definitions[index].success.kind === 'body-outlives-actor'; },
    isObserving() { return !disposed && !root.hidden; },
    open(id) { if (disposed) return; const selected = definitions.findIndex(value => value.id === id || value.setupScene.id === id); if (selected < 0) throw new Error('This score has no installed observed lesson.'); if (root.hidden) previousFocus = document.activeElement; choose(selected); root.hidden = false; title.tabIndex = -1; title.focus?.(); },
    observe(value) { if (!disposed && !root.hidden) { try { session.observe(value); } catch (error) { session.reset(); say('Lesson evidence was unavailable: ' + error.message); } } },
    observeEffect(receipt, context) { if (!disposed && !root.hidden) return session.observeEffect(receipt, context); return false; },
    observeMaterial(receipt, context) { if (!disposed && !root.hidden) return session.observeMaterial(receipt, context); return false; },
    observeDocument(receipt, context) { if (!disposed && !root.hidden) return session.observeDocument(receipt, context); return false; },
    observeReceipt(receipt, documentEpoch) { if (!disposed && !root.hidden) session.observeReceipt(receipt, documentEpoch); },
    dispose() { if (retirement.getReceipt()) return retirement.getReceipt(); disposed = true; stop(); session.dispose(); return retirement.retire([{ name: 'lesson-preparation', run: async () => { await active?.promise?.catch(() => {}); await navigation; await cancelLoad(); } }, { name: 'lesson-view', run: () => { for (const remove of listeners) remove(); root.replaceChildren(); root.remove(); definitions = []; previousFocus = null; } }]); }
  });
}
