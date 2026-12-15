import { JSDOM } from 'jsdom';
import { expect } from 'chai';
import { createNativeMidiCaptureView } from '../../js/app/midi-ui/NativeMidiCaptureView.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  const dom = new JSDOM('<main></main>'), document = dom.window.document;
  const status = [], releases = [], requests = [];
  let group = 0, captureId = 'capture', notify;
  const routes = {
    grantState: () => ({ direction: 'output' }),
    outputCapture: {
      state: () => ({ capture: { captureId, grant: 1, session: 1 }, count: 4, unconfirmed: 0, dropped: 0, maximumRecords: 65536,
        retainedBytes: 1, retainedSnapshots: 0, accepting: false }),
      subscribe(fn) { notify = fn; return () => { notify = null; }; },
      clear() { captureId = null; }
    },
    exportSubmittedClip: (options, controls) => new Promise((resolve, reject) => {
      const id = requests.length;
      const report = { captureId, scope: options.scope, group: options.scope === 'selected-group' ? options.group : null,
        packets: 4, leadingMicroseconds: 0, initialChannelInventory: { channels: [] }, sourceLinkage: { linkedPackets: 0, unlinkedPackets: 4 },
        quantization: { maximumTimingErrorUs: 0 }, exclusions: { tempoPackets: 0, meterPackets: 0, setupOrUnsupportedPackets: 0 },
        smf: options.format === 'smf1' ? { messages: 4, totalLosses: 0, omitted: 0, lossCounts: {} } : null };
      requests.push({ options, controls, reject, finish() { resolve({ report, release: () => releases.push(id) }); } });
    })
  };
  const view = createNativeMidiCaptureView({ document, container: document.querySelector('main'), routes,
    getGrant: () => 1, getGroup: () => group, onStatus: text => status.push(text) });
  const button = label => [...document.querySelectorAll('button')].find(node => node.textContent === label);
  const select = (label, value) => {
    const node = document.querySelector('[aria-label="' + label + '"]');
    node.value = value; node.dispatchEvent(new dom.window.Event('change'));
  };
  return { document, button, select, status, requests, releases,
    changeGroup(value) { group = value; view.render(); }, replace() { captureId = 'replacement'; notify(); },
    close() { view.dispose(); dom.window.close(); } };
}

describe('native submitted file preparation ownership', () => {
  it('keeps the prepared Clip and its report through draft changes, cancellation and capacity refusal', async () => {
    const f = fixture();
    try {
      f.button('Prepare submitted MIDI2 Clip').click(); f.requests[0].finish(); await turn();
      f.select('Submitted recording file format', 'smf1');
      expect(f.button('Save prepared MIDI2 Clip').disabled).to.equal(false);
      expect(f.document.body.textContent).to.include('Previous settings');
      f.button('Prepare submitted MIDI1 file').click();
      const pending = f.requests[1];
      expect(pending.options).to.include({ scope: 'selected-group', format: 'smf1', allowIncomplete: false });
      f.button('Cancel submitted file preparation').click();
      expect(pending.controls.signal.aborted).to.equal(true);
      pending.finish(); await turn();
      expect(f.releases).to.deep.equal([1]); expect(f.button('Save Clip attribution and loss report').disabled).to.equal(false);
      f.button('Prepare submitted MIDI1 file').click(); f.requests[2].reject(new Error('insufficient capacity')); await turn();
      expect(f.status.at(-1)).to.equal('insufficient capacity'); expect(f.releases).to.deep.equal([1]);
      f.button('Prepare submitted MIDI1 file').click(); f.requests[3].finish(); await turn();
      expect(f.releases).to.deep.equal([1, 0]); expect(f.button('Save prepared MIDI1 file').disabled).to.equal(false);
      f.replace(); expect(f.releases).to.deep.equal([1, 0, 3]); expect(f.button('Save prepared MIDI1 file').disabled).to.equal(true);
    } finally { f.close(); }
  });
  it('rejects a round trip through another group and a late result after disposal', async () => {
    const f = fixture(); f.select('Clip group scope', 'selected-group');
    f.button('Prepare submitted MIDI2 Clip').click(); f.changeGroup(2); f.changeGroup(0);
    expect(f.requests[0].controls.current()).to.equal(false);
    f.requests[0].finish(); await turn(); expect(f.releases).to.deep.equal([0]);
    f.button('Prepare submitted MIDI2 Clip').click(); f.close();
    expect(f.requests[1].controls.signal.aborted).to.equal(true);
    f.requests[1].finish(); await turn(); expect(f.releases).to.deep.equal([0, 1]);
  });
});
