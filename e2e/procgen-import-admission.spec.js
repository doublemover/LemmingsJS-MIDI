import { expect, test } from '@playwright/test';
import { createSeededImportCorpus, IMPORT_CORPUS_SEED } from './helpers/seededImportCorpus.js';

test('production project imports reject malformed graphs without changing the live world, history, route or stored checkpoint @boundary', { tag: ['@boundary', '@workstation-import-refusal'] }, async ({ page }, testInfo) => {
  test.setTimeout(180000);
  await page.goto('/procgen.html?e2e=1&seed=42&lanes=2');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain, null, { timeout: 60000 });
  await page.evaluate(() => {
    const runtime = window.__PROCGEN_LANES__, studio = window.__PROCGEN_STUDIO__;
    studio.transport.pause(); runtime.pause();
    for (let step = 0; step < 64 && !runtime.world.actors.length; step++) runtime.step();
    if (!runtime.world.actors.length) throw new Error('The authored import fixture needs a real born actor.');
  });
  const result = await page.evaluate(async ({ corpus, seed }) => {
    const studio = window.__PROCGEN_STUDIO__; studio.transport.pause();
    const controlAccepted = await studio.handlers.import(new File([JSON.stringify(studio.capture())], 'valid-control.json', { type: 'application/json' }));
    if (!controlAccepted) throw new Error('The unmodified control checkpoint did not import.');
    const world = window.__PROCGEN_LANES__.world;
    const { createProcgenSessionStorage } = await import('/js/app/procgen/workstation/ProcgenSessionStorage.js');
    const storage = createProcgenSessionStorage(), original = studio.capture();
    await storage.saveDocument('doc:import-preserved', 0, original, 'original');
    const stored = JSON.stringify(await storage.loadDocument('doc:import-preserved')), checkpoint = JSON.stringify(original.world), project = studio.getProject();
    const documentState = JSON.stringify(studio.getDocumentState()), history = JSON.stringify(studio.handlers.historyState());
    const readRoute = () => {
      const state = studio.ports.getState();
      return JSON.stringify({ inputId: state.inputId, noteOutputId: state.noteOutputId, clockOutputId: state.clockOutputId, thru: state.thru,
        noteOutputIds: state.noteOutputIds, activeNoteOutputIds: state.activeNoteOutputIds, authorizedNoteOutputIds: state.authorizedNoteOutputIds, mpeZone: state.mpeZone });
    };
    const route = readRoute();
    const owner = session => session.world.graph.owners.find(entry => entry.name === 'world').props;
    const actor = session => session.world.graph.nodes.find(entry => entry.type === 'Lemming');
    const cases = [
      ['null-node', session => session.world.graph.nodes.push(null)],
      ['unknown-tag', session => session.world.graph.nodes.push({ type: 'QualificationUnknown', props: {} })],
      ['unknown-owner', session => session.world.graph.owners[0].name = 'qualification-unknown'],
      ['duplicate-owner', session => session.world.graph.owners.push(structuredClone(session.world.graph.owners[0]))],
      ['missing-owner', session => session.world.graph.owners.pop()],
      ['invalid-reference', session => { owner(session).actors = { ref: 2000000 }; }],
      ['unknown-external', session => { owner(session).checkpointHazardFixture = { external: 'qualification-missing' }; }],
      ['method-shadow', session => { owner(session).step = 'private qualification sentinel'; }],
      ['unknown-owner-property', session => { owner(session).qualificationUnknownField = 1; }],
      ['owner-timer-resource', session => { owner(session).timer = { ref: 0 }; }],
      ['owner-stall-resource', session => { owner(session).stall = { ref: 0 }; }],
      ['owner-trigger-resource', session => { owner(session).triggerManager = { ref: 0 }; }],
      ['owner-runtime-resource', session => { owner(session).runtime = { external: 'stall' }; }],
      ['scalar-typed-array', session => session.world.graph.nodes.push({ type: 'Float64Array', values: 64 })],
      ['array-shape', session => { session.world.graph.nodes.find(entry => entry.type === 'Array').props = { length: 1000000000 }; }],
      ['lane-envelope', session => { owner(session).laneCount++; }],
      ['lane-array-length', session => { session.world.graph.nodes[owner(session).laneSeeds.ref].values.pop(); }],
      ['lane-array-type', session => { const node = session.world.graph.nodes[owner(session).laneSeeds.ref]; node.type = 'Array'; }],
      ['nonfinite-frontier', session => { session.world.graph.nodes[owner(session).frontiers.ref].values[0] = { special: 'Infinity' }; }],
      ['exhausted-tick', session => { owner(session).tickIndex = Number.MAX_SAFE_INTEGER; }],
      ['exhausted-actor', session => { owner(session).nextActorId = Number.MAX_SAFE_INTEGER; }],
      ['actor-frontier', session => { owner(session).nextActorId = 0; }],
      ['actor-method-shadow', session => { actor(session).props.process = 'private qualification sentinel'; }],
      ['actor-runtime', session => { actor(session).props.runtime = { ref: 0 }; }],
      ['actor-null-runtime', session => { actor(session).props.runtime = null; }],
      ['actor-action', session => { actor(session).props.action = { ref: 0 }; }],
      ['duplicate-actor', session => { session.world.graph.nodes.push(structuredClone(actor(session))); }],
      ['exhausted-causal-sequence', session => { session.world.physicalIdentity.causalSequence = Number.MAX_SAFE_INTEGER; }]
    ];
    const requests = [
      ...cases.map(([name, mutate]) => ({ name, materialize: () => { const session = structuredClone(original); mutate(session); return session; } })),
      ...corpus.map(item => ({ name: item.name, materialize: () => {
        if (!item.path.length) return structuredClone(item.value);
        const session = structuredClone(original), target = item.path.slice(0, -1).reduce((value, key) => value[key], session);
        target[item.path.at(-1)] = structuredClone(item.value); return session;
      } }))
    ];
    const outcomes = [];
    for (const { name, materialize } of requests) {
      const session = materialize(), start = performance.now();
      const accepted = await studio.handlers.import(new File([JSON.stringify(session)], name + '.json', { type: 'application/json' }));
      const status = document.querySelector('.studio-status')?.textContent || '';
      outcomes.push({ name, accepted, durationMs: performance.now() - start, sameWorld: window.__PROCGEN_LANES__.world === world,
        sameProject: studio.getProject() === project, sameDocument: JSON.stringify(studio.getDocumentState()) === documentState,
        sameCheckpoint: JSON.stringify(studio.capture().world) === checkpoint, sameHistory: JSON.stringify(studio.handlers.historyState()) === history,
        sameRoute: readRoute() === route, operationRetired: studio.getOperationState() === null,
        boundedError: status.length > 0 && status.length < 1000 && !status.includes('private qualification sentinel'), status });
    }
    let reads = 0;
    const oversized = await studio.handlers.import({ size: 64 * 1048576 + 1, text() { reads++; throw new Error('unadmitted read'); }, stream() { reads++; throw new Error('unadmitted stream'); } });
    const sameStored = JSON.stringify(await storage.loadDocument('doc:import-preserved')) === stored; storage.close();
    return { controlAccepted, outcomes, oversized, reads, sameStored, oversizedOperationRetired: studio.getOperationState() === null,
      corpus: { seed, count: corpus.length, mutations: corpus } };
  }, { corpus: createSeededImportCorpus(), seed: IMPORT_CORPUS_SEED });
  expect(result.outcomes).toHaveLength(92); expect(result.corpus.count).toBe(64);
  for (const outcome of result.outcomes) {
    expect(outcome, outcome.name).toMatchObject({ accepted: false, sameWorld: true, sameProject: true, sameDocument: true,
      sameCheckpoint: true, sameHistory: true, sameRoute: true, operationRetired: true, boundedError: true });
    expect(outcome.durationMs, outcome.name).toBeLessThan(10000);
  }
  expect(result).toMatchObject({ controlAccepted: true, oversized: false, reads: 0, sameStored: true, oversizedOperationRetired: true });
  console.log('PROJECT_IMPORT_ADMISSION_RECEIPT ' + JSON.stringify(result));
  await testInfo.attach('project-import-admission-receipt', { contentType: 'application/json', body: JSON.stringify(result, null, 2) });
});

test('deep checkpoint chains survive real import, recapture and refusal of an invalid terminal reference', { tag: ['@boundary', '@workstation-import-refusal'] }, async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/procgen.html?e2e=1&seed=42&lanes=2');
  await page.waitForFunction(() => window.__PROCGEN_STUDIO__ && window.__PROCGEN_LANES__?.world?.terrain);
  const result = await page.evaluate(async () => {
    const studio = window.__PROCGEN_STUDIO__, original = window.__PROCGEN_LANES__.world;
    studio.transport.pause(); window.__PROCGEN_LANES__.pause();
    const session = structuredClone(studio.capture()), graph = session.world.graph, first = graph.nodes.length, count = 5001;
    const root = graph.owners.find(item => item.name === 'world').props;
    root.checkpointHazardFixture = { ref: first };
    for (let i = 0; i < count; i++) graph.nodes.push({ type: 'Object', props: i === count - 1 ? { end: 42 } : { next: { ref: first + i + 1 } } });
    const load = () => studio.handlers.import(new File([JSON.stringify(session)], 'chain.json', { type: 'application/json' }));
    const admitted = await load(), world = window.__PROCGEN_LANES__.world;
    if (!admitted) return { admitted, status: document.querySelector('.studio-status')?.textContent };
    let link = world.checkpointHazardFixture;
    for (let i = 1; i < count; i++) link = link.next;
    const saved = JSON.stringify(studio.capture().world), project = studio.getProject(), history = JSON.stringify(studio.handlers.historyState());
    graph.nodes.at(-1).props.next = { ref: graph.nodes.length };
    const rejected = !await load();
    return { admitted, replaced: world !== original, terminal: link.end, rejected, retained: world === window.__PROCGEN_LANES__.world &&
      saved === JSON.stringify(studio.capture().world) && project === studio.getProject() && history === JSON.stringify(studio.handlers.historyState()),
    settled: studio.getOperationState() === null };
  });
  expect(result).toEqual({ admitted: true, replaced: true, terminal: 42, rejected: true, retained: true, settled: true });
});
