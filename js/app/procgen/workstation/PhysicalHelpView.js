import { HELP_TOPICS, helpTopic } from '../../controls/HelpTopics.js';
import { createPhysicalSoundReport, describeSelectedProcessor, explainPhysicalCause } from './PhysicalCauseExplanation.js';
import { createOwnedResourceReservation } from '../../resources/OwnedResourceReservation.js';

let serial = 0;
export function createPhysicalHelpView({ document, dispatcher, displayScheduler, resourceBudget, readSelected, readSources = () => undefined, performAction, openLesson = null, onStatus = () => {} }) {
  const storage = createOwnedResourceReservation({ budget: resourceBudget, owner: 'physical-help-' + (++serial), kind: 'contextual-help-and-selected-cause', category: 'graphics', bytes: 262144 });
  const node = (tag, text = '') => { const el = document.createElement(tag); el.textContent = text; return el; };
  const dialog = node('dialog'); dialog.className = 'studio-dialog studio-physical-help'; dialog.setAttribute('aria-label', 'Physical music help and selected cause');
  const heading = node('h2', 'Physical music help'), search = node('input'), topics = node('div'), diagnosis = node('section'), shortcuts = node('details'), shortcutTitle = node('summary', 'Current registered shortcuts'), shortcutRows = node('dl');
  const close = node('button', 'Close help'), refresh = node('button', 'Refresh selected cause'), remedy = node('button');
  const download = node('button', 'Download selected sound report');
  for (const button of [close, refresh, remedy, download]) button.type = 'button';
  const resultCount = node('output'); resultCount.setAttribute('aria-live', 'polite');
  search.type = 'search'; search.maxLength = 160; search.setAttribute('aria-label', 'Search physical music concepts');
  shortcuts.append(shortcutTitle, shortcutRows); dialog.append(heading, search, resultCount, diagnosis, refresh, remedy, download, topics, shortcuts, close);
  (document.getElementById('procgenPresentationRoot') || document.body).append(dialog);
  let disposed = false, previousFocus = null, mode = 'evidence', lastKey = null, action = null, topicKey = null;
  const practiceIds = new Set(HELP_TOPICS.map(row => row.exampleFixture).filter(Boolean));
  const listeners = [], listen = (el, event, run) => { el.addEventListener(event, run); listeners.push(() => el.removeEventListener(event, run)); };
  const selectionKey = source => JSON.stringify([source?.lane?.id, source?.selectedActor ?? null]);
  let displayedSelection = null;
  const processor = node('p');
  processor.setAttribute('aria-label', 'Local processor evidence');
  processor.style.overflowWrap = 'anywhere';
  diagnosis.after(processor);
  let processorKey = null;
  const refreshProcessor = source => {
    let lease;
    try {
      lease = createOwnedResourceReservation({ budget: resourceBudget, owner: 'selected-processor-' + serial,
        kind: 'selected-processor-inspection', category: 'candidate', bytes: 2 * 1048576 });
      processor.textContent = describeSelectedProcessor(source, readSources()) + ' Use Refresh selected cause for a new reading.';
    } catch {
      processor.textContent = 'Processor evidence unavailable. Refresh the selected cause after output preparation.';
    } finally { lease?.release(); }
  };
  const render = () => {
    if (disposed || !dialog.open) return;
    const commands = dispatcher.list(), source = readSelected(), explanation = explainPhysicalCause(source), query = search.value.trim().toLowerCase();
    const key = JSON.stringify([mode, query, source?.lane?.id, source?.selectedActor, source?.revision, source?.mix?.outputState, explanation.evidenceRevision, source?.operational?.identity, dispatcher.bindingState(), commands.map(row => row.enabled)]);
    if (key === lastKey) return; lastKey = key;
    const registered = new Map(commands.map(command => [command.id, command]));
    const matching = HELP_TOPICS.filter(value => [value.concept, value.shortHint, value.parameterId,
      value.exampleFixture?.replaceAll('-', ' '), registered.get(value.commandId)?.label].join(' ').toLowerCase().includes(query));
    const primary = helpTopic(mode), ordered = primary && matching.includes(primary) ? [primary, ...matching.filter(value => value !== primary)] : matching;
    const nextTopicKey = JSON.stringify([mode, query, commands.map(row => [row.id, row.label, row.enabled])]);
    if (nextTopicKey !== topicKey) {
      topicKey = nextTopicKey;
      resultCount.textContent = ordered.length ? ordered.length + ' matching topics' : 'No matching topics. Try spacing, contact or pitch.';
      const activeLesson = document.activeElement?.dataset?.lessonId;
      topics.replaceChildren(...ordered.map(value => {
        const section = node('section');
        section.append(node('h3', value.concept), node('p', value.shortHint));
        if (value.commandId) {
          const command = registered.get(value.commandId);
          section.append(node('p', command ? command.label + (command.enabled ? '' : ' · currently unavailable') : 'Command unavailable in this view'));
        }
        if (value.exampleFixture && openLesson) {
          const practice = node('button', 'Find lesson · ' + value.exampleFixture.replaceAll('-', ' '));
          practice.type = 'button'; practice.dataset.lessonId = value.exampleFixture;
          section.append(practice);
        }
        return section;
      }));
      if (activeLesson) [...topics.querySelectorAll('button')].find(button => button.dataset.lessonId === activeLesson)?.focus({ preventScroll: true });
    }
    displayedSelection = selectionKey(source);
    const nextProcessorKey = JSON.stringify([displayedSelection, source?.revision, explanation.eventId, explanation.sourceTick]);
    if (processorKey == null) {
      processorKey = nextProcessorKey;
      refreshProcessor(source);
    } else if (nextProcessorKey !== processorKey) {
      processor.textContent = 'The selected event changed. Refresh selected cause to inspect the current processor evidence.';
      processorKey = 'stale';
    }
    const actor = source?.selectedActor;
    diagnosis.replaceChildren(node('h3', 'Selected cause · ' + (source?.lane?.name || 'unavailable') + (actor ? ' · Actor ' + actor.actorId : '')),
      node('p', (explanation.sourceTick == null ? 'No recorded tick' : 'Tick ' + explanation.sourceTick) + ' · coverage ' + explanation.coverage + '. This observation comes from retained history.'),
      ...explanation.stages.map(value => { const row = node('p'); row.append(node('strong', value.label + ' · ' + value.state + ': '), document.createTextNode(value.detail)); return row; }));
    action = explanation.action; remedy.hidden = !action; remedy.textContent = action?.label || '';
    shortcutRows.replaceChildren(...commands.slice(0, 96).flatMap(value => [node('dt', value.label + (value.enabled ? '' : ' · currently unavailable')), node('dd', value.shortcut || 'No shortcut assigned')]));
  };
  const surface = displayScheduler.register({ id: 'physical-context-help-' + serial, element: dialog, intervalMs: 250, write: render });
  const invalidate = () => { lastKey = null; surface.invalidate(); };
  listen(search, 'input', invalidate); listen(refresh, 'click', () => { processorKey = null; invalidate(); }); listen(close, 'click', () => dialog.close());
  listen(download, 'click', () => {
    if (disposed || !dialog.open) return;
    let lease, url;
    try {
      const source = readSelected();
      if (selectionKey(source) !== displayedSelection) {
        render();
        throw new Error('The selected lane or actor changed. Review the updated cause before downloading.');
      }
      if (!source?.lane) throw new Error('Select a lane before saving a report.');
      lease = createOwnedResourceReservation({ budget: resourceBudget, owner: 'selected-sound-report-' + serial,
        kind: 'selected-sound-report', category: 'candidate', bytes: 2 * 1048576 });
      const report = createPhysicalSoundReport(source, readSources());
      const blob = new Blob([JSON.stringify(report)], { type: 'application/json' });
      if (blob.size > 65536) throw new Error('This sound report exceeds its export limit.');
      const link = node('a');
      link.href = url = URL.createObjectURL(blob); link.download = 'selected-sound.json'; link.click();
      resultCount.textContent = 'Download requested for ' + report.events.length + ' retained intents · coverage ' + report.coverage + '. Audio and device names excluded.';
    } catch (error) { resultCount.textContent = error.message; }
    finally {
      if (url) setTimeout(() => { URL.revokeObjectURL(url); lease.release(); }, 0);
      else lease?.release();
    }
  });
  listen(dialog, 'close', () => {
    if (dialog.open) return;
    lastKey = processorKey = null;
    processor.textContent = '';
    if (previousFocus?.isConnected && (!document.activeElement || document.activeElement === document.body))
      previousFocus.focus?.({ preventScroll: true });
  });
  listen(topics, 'click', event => {
    const id = event.target?.dataset?.lessonId;
    if (!dialog.open || !openLesson || !practiceIds.has(id)) return;
    dialog.close();
    Promise.resolve().then(() => !disposed && openLesson('lesson.' + id)).catch(error => onStatus(error.message));
  });
  listen(remedy, 'click', () => {
    if (!action || disposed || !dialog.open) return;
    const captured = action, selection = displayedSelection;
    if (selectionKey(readSelected()) !== selection) {
      render();
      resultCount.textContent = 'The selected lane or actor changed. Review the updated cause before continuing.';
      return;
    }
    dialog.close();
    Promise.resolve().then(() => {
      if (disposed || dialog.open) return;
      if (selectionKey(readSelected()) !== selection) return onStatus('The selected lane or actor changed. Review Why no sound again.');
      return performAction(captured);
    }).catch(error => onStatus(error.message));
  });
  const unwatch = dispatcher.watchBindings(invalidate);
  return Object.freeze({ open(topicId = 'evidence') { if (disposed) return false; mode = topicId; previousFocus = document.activeElement; search.value = ''; lastKey = processorKey = null;
    if (!dialog.open) dialog.showModal(); render(); search.focus(); return true; }, invalidate,
  dispose() { if (disposed) return; disposed = true; unwatch(); surface.dispose(); for (const unlisten of listeners) unlisten(); dialog.remove(); storage.release(); } });
}
