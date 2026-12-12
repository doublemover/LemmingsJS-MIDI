import { expect } from 'chai';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isBuiltin } from 'node:module';
import { collectRuntimeSourceClosure, discoverRuntimeDependencies } from '../scripts/RuntimeSourceClosure.js';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
describe('ProcGen resource entry and optional runtime graph', function() {
  this.timeout(15000);
  it('keeps the physical core headless and prevents presentation from owning simulation clocks', async () => {
    const entries = ['js/app/procgen/ProcgenLaneWorld.js', 'js/app/procgen/workstation/CausalMusicEngine.js'];
    const graph = await collectRuntimeSourceClosure({ rootDir, entries });
    expect(graph.dependencies).to.deep.equal([]);
    const forbidden = /\/(?:editor|midi-ui|e2e)\/|(?:Storage|BridgeClient|NativeMidiRoutes|View|Renderer|IndexedDB)\.js$/;
    for (const file of graph.files) {
      expect(file.path).not.to.match(forbidden);
      if (!file.path.endsWith('.js')) continue;
      const text = await fs.readFile(path.join(rootDir, file.path), 'utf8');
      expect(discoverRuntimeDependencies(file.path, text).filter(isBuiltin), file.path).to.deep.equal([]);
    }
    const renderer = 'js/app/procgen/ProcgenLaneRenderer.js';
    const tree = ts.createSourceFile(renderer, await fs.readFile(path.join(rootDir, renderer), 'utf8'), ts.ScriptTarget.Latest, true);
    const violations = [];
    const visit = node => {
      if (ts.isPropertyAccessExpression(node) && /^(?:this\.)?world$/.test(node.expression.getText(tree))) {
        const parent = node.parent;
        const write = ts.isBinaryExpression(parent) && parent.left === node &&
          parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
        if (write || ts.isPostfixUnaryExpression(parent) || ts.isPrefixUnaryExpression(parent) &&
            [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(parent.operator) ||
            ts.isCallExpression(parent) && ['step', 'reset', 'enqueueIntervention', 'setGroundAt', 'removeGroundAt'].includes(node.name.text))
          violations.push(parent.getText(tree));
      }
      ts.forEachChild(node, visit);
    };
    visit(tree); expect(violations).to.deep.equal([]);
  });
  it('keeps classic view/editor and E2E execution outside the static instrument entry', async () => {
    const pending = ['js/app/procgenBoot.js'], files = new Set();
    while (pending.length) {
      const name = pending.pop(); if (files.has(name)) continue; files.add(name);
      const source = await fs.readFile(path.join(rootDir, name), 'utf8');
      if (!name.endsWith('.js')) continue;
      const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
      for (const node of tree.statements) if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('.')) {
        pending.push(path.posix.normalize(path.posix.join(path.posix.dirname(name), node.moduleSpecifier.text)));
      }
    }
    for (const name of ['js/app/bootstrap.js', 'js/game/GameView.js', 'js/game/game-view/GameViewCore.js', 'js/editor/EditorLevelLoader.js', 'js/editor/EditorSession.js', 'js/app/e2eHarness.js']) expect(files.has(name), name).to.equal(false);
    expect([...files].filter(name => name.startsWith('js/app/e2e/') || name.startsWith('js/editor/'))).to.deep.equal([]);
    for (const tool of ['PhysicalDomainEditor', 'PhysicalFeedbackView', 'PhysicalAuthoringView', 'PhysicalJunctionView',
      'ReleaseGestureView', 'AcousticFieldEditor', 'SoundSeedLabView', 'NativeMidiConnectionView', 'CausalTakeAudioRenderView', 'SympatheticMapView']) {
      expect([...files].some(path => path.endsWith('/' + tool + '.js')), tool).to.equal(false);
    }
    for (const path of ['js/midi/native/NativeMidiBridgeClient.js', 'js/midi/native/NativeMidiRoutes.js',
      'js/midi/native/NativeMidiIngress.js', 'js/app/procgen/workstation/CausalNativeMidiSink.js']) expect(files.has(path), path).to.equal(false);
    expect(files.has('js/app/procgen/ProcgenResourceFactory.js')).to.equal(true);
    expect(files.has('js/game/GameFactory.js')).to.equal(true);
    for (const name of ['RectangularMembraneView', 'SpectralFreezeView', 'TravelColorationView', 'CrossExcitationView', 'QuarryEchoView', 'SoundContentLibrary', 'ShapeFoundryView']) expect(files.has('js/app/midi-ui/' + name + '.js'), name).to.equal(false);
  });
  it('declares deferred entries to the existing source-bound packager', async () => {
    const entry = 'js/app/procgenBoot.js', source = await fs.readFile(path.join(rootDir, entry), 'utf8');
    const files = new Set(discoverRuntimeDependencies(entry, source).map(value => path.posix.normalize(path.posix.join(path.posix.dirname(entry), value))));
    for (const name of ['js/app/bootstrap.js', 'js/game/GameView.js', 'js/editor/EditorLevelLoader.js', 'js/app/e2eHarness.js', 'js/app/procgen/ProcgenResourceFactory.js']) expect(files.has(name), name).to.equal(true);
    const controller = 'js/app/procgen/workstation/ProcgenWorkstation.js';
    const toolEntries = new Set(discoverRuntimeDependencies(controller, await fs.readFile(path.join(rootDir, controller), 'utf8')));
    for (const name of ['RectangularMembraneView', 'SpectralFreezeView', 'TravelColorationView', 'CrossExcitationView', 'QuarryEchoView', 'SoundContentLibrary', 'ShapeFoundryView']) expect(toolEntries.has('../../midi-ui/' + name + '.js'), name).to.equal(true);
    const loader = 'js/app/procgen/DeferredWebMidi.js';
    expect(discoverRuntimeDependencies(loader, await fs.readFile(path.join(rootDir, loader), 'utf8'))).to.include('../../vendor/webmidi.js');
    expect(await fs.readFile(path.join(rootDir, 'procgen.html'), 'utf8')).not.to.include('src="js/vendor/webmidi.js"');
  });
});
