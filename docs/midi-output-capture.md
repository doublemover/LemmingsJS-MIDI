# Bounded MIDI output capture

The existing MIDI Expert and procgen Details panels can start and stop a finite recording, export JSONL or CSV, and inspect a summary and piano roll on demand. Recording attaches observers to the current routers and local audio outputs; it does not enable MIDI, open devices, create notes, or change project settings. Stopped observers are detached. Replacement routers receive an active observer only.

## Evidence boundaries

- `request`: an enabled, output-bound game event or local audition requested a note or phrase. Disabled routes and unmapped spawn/land events are excluded.
- `scheduled`: the existing scheduler accepted a logical note and its planned lifecycle.
- `api-dispatch` / `api-failed`: the existing channel API returned or threw. Accepted calls are distinct from physical MIDI delivery. A method returning no value is treated as accepted.
- `synth-scheduled`, `synth-release`, `synth-end`: the existing local oscillator or buffer source was scheduled, released, or ended. A future schedule may subsequently be cancelled.
- `synth-render-sample`: demand inspection sampled the existing output graph through a cached analyser tap. RMS and peak describe rendered signal at that boundary, qualified by the actual localMasterGain multiplier at sampling time; acoustic playback and physical device receipt remain unverified.
- `drop`, `cancelled`, `coalesced`: bounded output admission, expiry, cancellation, and repeated-controller decisions, with reasons. Visual and simulation events continue independently.
- `context-change`: bounded settings changes recorded by the panel integration. Per-note scale and origin values retain the context captured when notes were planned.

Records include host monotonic dispatch time, intended and scheduled times where available, musical tick/beat, channel/program/pitch/velocity, note ownership IDs, matched release duration, controller values, and lane/lemming/event origin. `beatClock=simulation-base-ticks` uses the same base-tick/base-BPM domain as the bar transport; it remains stable across speed changes. Phrase cells use their actual dispatch tick. `audioTime` is seconds on the local AudioContext clock, not the host clock. Missing authored procgen level identity is left absent. Seed, generation, lane seed, recipe/theme, scale and bounded settings references qualify reproducibility without copying full projects.

## Record detail and history limits

A capture is a bounded diagnostic view. Record a causal take when you need
complete nested pitch, expression, source and automation data for replay.
The JSONL header stores session totals in `state.projection`. Each affected
record carries its own `projection` counts, also available in the CSV
projection column. These count discarded fields and excess array entries,
values replaced with null, and shortened strings or keys. CSV itself uses a
fixed subset of fields. Ring overwrites and gate-tracking limits have their
own counters. A record may have reduced fields even before the ring fills.
When a lifecycle identity is shortened or omitted, the inspector marks
lifecycle coverage partial and skips the affected match.

**Why no sound?** in the physical workstation shows the selected local
onset's processor result on demand. Refresh the reading after a new event.
The downloaded selected sound report uses local identifiers, separates
outcome and application frames and includes a matching terminal frame when
available. Browser underruns are cumulative for the audio context. A
missing, hidden or stale reading stays unknown. These counters do not
identify which note caused an underrun or establish that a user heard it.

## Limits and lifecycle

`createMidiOutputCapture({ capacity, maxDurationMs, nowMs })` exposes `start(metadata)`, `stop(reason)`, `isActive()`, `record(stage, fields)`, `getState()`, `snapshot()`, `toJSONL()` and `toCSV()`. Defaults are 4,096 records and two minutes; ceilings are 32,768 records and five minutes. Capture uses a fixed ring, at most 64 flat fields and 2,048 serialized field characters per record, 32 scalar array entries, and bounded metadata with at most 256 nodes and structural depth 5. Note-gate bookkeeping is capped at 512. `getState()` reports active status, counts, overwritten records, duration/stop reason and observed open gates. A dropped prefix makes lifecycle analysis explicitly partial. Starting mid-note can also produce unmatched releases whose note-on preceded the session; the summary qualifies this boundary. Stop freezes observation; it does not release musical notes. Use the existing Panic control to inspect note cleanup.

Demand analysis is limited to 32,768 retained records, 512 gate keys and 32 same-pitch gates per key. Lifecycle IDs are indexed by output and capture scope. Structured analysis retains at most 2,048 note details; the piano roll draws at most 1,024. It reports per-lane requested/accepted density and register, scheduled polyphony, pitch classes against each note's captured scale, interval/rhythm/repetition counts, dispatch-versus-schedule timing, admission fairness, active-channel program/pan/timbre changes, held/open gates and orphan releases. These measurements do not rate musical quality. Negative dispatch jitter denotes API scheduling ahead of playback time.

## Reproducible finite fixtures

From the checkout, run:

`node scripts/midi-capture-fixture.js --name=ensemble`

This deterministic fake-channel sample covers 64 busy lanes with chord expansion, wall-clock budgets, speed changes, held notes, ownership release and Panic. It writes ignored artifacts to `temp/midi-capture-fixture/`: JSONL, CSV, a readable summary, structured analysis and a standalone piano-roll HTML file. No physical sends occur. Inspect an exported capture offline with `--input=path/to/capture.jsonl --out-dir=temp/capture-inspection`; input is capped at 32 MiB and 32,768 records.

With the existing local server at port 8094 and cached Playwright/Edge available, run:

`node scripts/midi-capture-native.js --name=ensemble`

This fresh 1920×1080 desktop context installs the repository Web MIDI stub, uses normal main Expert controls, captures actual level events, then captures a 16-cell local audition spaced over 14.4 seconds. It records a demand-render sample and verifies cancellation prevents later schedules. Browser audio is muted; the fixture asserts Web MIDI remains disabled and reports page errors. Artifacts are written to `temp/midi-capture-native/`. Unit fake-clock coverage follows cancellation beyond the complete audition horizon. These fixtures verify APIs, scheduling and rendered graph signal, without claiming acoustic assessment.

## Workstation recorded-output MIDI plans

MIDI file preparation selects one source layer and one recorded output before
writing bytes. The current MIDI action prefers API-accepted output when present,
otherwise it labels authored MIDI intent. Input and forwarded output copies are
not combined. API callers may request `sourceLayer` explicitly. The planner is
included in critical checkJs and uses the snapshot producer's bounded route
inventory; the worker independently rebuilds and validates that inventory. The
Project menu exposes source, timing and layout choices. Recorded MIDI defaults
to SMF0 with one combined track. SMF1 places tempo, meter and the embedded
report in a conductor track and keeps the selected output in one performance
track. Both end at the last retained tick. API callers can set `layout` to
`smf0` or `smf1`. The prepared file identifies its actual layout.
Choose submitted output only, authored intent, or the default preference for
submitted output. No input/Thru copies are combined with the chosen layer.

If multiple recorded outputs share channels, a nonmodal, searchable16-row chooser
requires one output per file. The admitted original prefix remains owned while
choosing. Cancel, source replacement or view retirement retires the request and
preserves the previous prepared file. Each selected output keeps its original
channels and all deliberate unisons. A reused output ID is split again by its
recorded connection epoch and route revision. The chooser names known epochs and
labels unrecorded connection identity; missing historical identity is not guessed.
API callers can select the captured route index, while a plain output ID still
requires a choice when several epochs share it. Notes cannot pair across these
boundaries. Import separate files onto the intended
receiver routes; the files do not configure DAW routing.

The worker orders retained events by tick before pairing notes, using
submission order at equal ticks. This handles scheduled releases that arrived
before their onsets. The report records the recording revision when available,
the number of rounded times, the maximum beat error and adjacent distinct
times that collapsed onto the same tick. Observed drops or known gaps always
mark the file partial. Unmatched releases and onsets have separate counts.

The embedded `exportPlan` records source layer, selected output hash/ordinal,
included/excluded message counts, retained absolute beat placement and protocol
scope. Raw endpoint IDs/names are not embedded. Matching notes are balanced only
inside the selected output; pending future releases are not invented. Captured
tempo boundaries determine the initial tempo, preserving all later tempo records.
If capture starts after beat zero, the manifest names the unobserved silent
prefix. Without a captured tempo, the caller-declared fallback is explicit.
Current UI tempo cannot replace a captured boundary. File timing defaults to the
original absolute beat position. “Start at recording boundary” subtracts the
earliest captured transport boundary from every selected event and tempo change,
retaining relative silence and captured tempo values. It refuses an absent
boundary or selected messages that predate it. The worker recomputes this origin
from actual tempo rows instead of trusting a host summary. Choices are disabled
while preparation owns the source; changing a choice does not alter a prepared
file. Numeric epoch/revision and time-origin choices accompany the manifest.

This is compatibility export of captured MIDI1 channel bytes. Full semantic/UMP
loss reporting and original-UMP capture/projection remain #1093 work. The file
codec below consumes original UMP snapshots.
Physical source-score export uses the separate typed #986 contract.

## Physical take MIDI1 revoice

**Physical take MIDI1** reads the selected finished take through its verified
owned semantic journal source, then projects it in an admitted worker. This is a
new realization of captured musical intent, separate from the recorded submitted
output. Choose a melodic target program from 1 to 128. This replaces the source timbre.

The file layout defaults to **SMF0**, with one combined track. **SMF1** puts
tempo and the embedded manifest on the conductor track and all channel events
on a single performance track. Both tracks end at the same captured crop tick,
including an empty or trailing silent interval. Keeping channel events together
preserves their order when a release and the next attack share a tick.

The bounded source must have covered semantic history, retained empty initial and
final voice inventories and no remaining page. Select one captured physical-clock
epoch per file.
Open note histories, unsupported prepared-body output, missing onsets, unknown
expression and insufficient channel capacity refuse preparation. The default
closed crop refuses notes crossing either cut. An explicit derived crop can
restart a held voice at its last captured pitch and expression and end it at
the other cut. The manifest reports each added attack and release as a count.
The exporter never steals voices or merges channels.

Independent allocation gives each concurrent semantic voice one of fifteen
melodic channels, excluding channel 10. Legacy MPE uses a lower zone with
channel 1 as manager and channels 2–16 as members. The negotiated MIDI1 MPE
Profile option requires the selected lane's current single-group allocation,
classic pressure and CC74. The receiver must already have that profile enabled.
The file reports omitted member pan. Initial RPN pitch range/program and per-onset expression state precede
the attack. The retained release and bend reset precede channel reuse, including
same-tick reuse. Captured sounding pitch and reference frequency determine the
note address plus bend. Pressure, pan, velocity and pitch precision reductions
are reported; zero semantic velocity refuses export, while small positive values
remain nonzero Note Ons with measured promotion error.

The physical timeline determines beats, tempo changes, crop origin/end and
trailing selected silence. Canonical intent order is a distinct ordering mode;
original nullable fact sequences remain metadata and are never replaced by
invented fact identities. Protocol expansion and quantized ties retain capture
order. Source times are not rewritten with callback arrival or current UI BPM,
and live lateness repair is not applied. An embedded manifest records source
take/revision/hash, timing error, capacity/assignment policy and lowering losses.
The receiver still has to honor the emitted channel/RPN/program messages; no
historical hardware timbre or submitted-output reproduction is claimed.

This product path bounds input to8192 intents and8192 journal records. When a
take spans several clock epochs, a searchable chooser selects one independent
score origin. Epochs from before recording started are excluded. The worker
validates the initial clock as a value-preserving prefix of its final history and
replays captured voice lifetimes across the entire source. A note crossing either
side of the selected epoch cut refuses export; no pickup or release is invented.
The manifest reports selected/excluded intent counts and the epoch ordinal.
A derived crop cannot reconstruct an original envelope or receiver state.
Cancellation preserves the live world, project and previous prepared artifact.

## Original UMP Clip File codec

The ports owner now captures original `sendEvent({umpWords, ...})` requests once,
before any MIDI1 lowering or stateful relative-controller resolution. These are
`umpIntent` rows with `publication: authored-not-submitted`. They retain exact
owned words, original attribution, output/connection/route identities and explicit
score beats. A rejected route or lowering policy does not turn authored UMP into
an accepted output trace. Repeated equal words remain separate requests. MIDI1
messages produced by lowering retain their separate adapter-accepted evidence.

`ports.getRecording({protocol: 'ump'})` selects these original rows and transport
boundaries; `protocol: 'midi1'` selects byte observations and boundaries. Default
`all` retains both artifacts. `getState().originalUmp` reports captured-request
coverage, drops, unmapped source times and the metadata reservation. That coverage
does not establish a closed note lifecycle or receiver submission. Missing score
beats remain null with `source-clock-unmapped`; current tempo is not substituted.
Original IDs are preserved within explicit bounds or the capture refuses the row,
rather than truncating an identity. Numeric safe-integer IDs remain numbers.

Original capture shares the recording prefix/cap/clear lifecycle, with an extra
32MiB metadata/word estimate bound, at most100000 requests and a separately
charged growing reservation. Clear/disposal require acknowledged retirement;
unknown retirement stays charged. It copies only the current packet and bounded
attribution per request. Capture refusal does not change live lowering/delivery.
Original record and pressure observers run after capture commits. The command
owns its packet before observers run; route/policy replacement, Panic, flush or
disposal fences delivery of that old request. A clear starts a fresh capture
owner. At most32 retained export sources may hold the old owner, and its metadata
reservation stays charged until all source leases and pending producers release.
Disposal drops live recording rows before releasing their capture reservation.

The compatibility snapshot tags original UMP separately. A UMP-only source is
refused as MIDI1 export; mixed byte exports count excluded original intents in
their manifest. Neither direct nor worker compatibility writers silently treat
original UMP as an empty successful file. Direct note balancing also respects
known connection epochs and route revisions.

The Project menu offers **MIDI2 Clip**, **MIDI** (compatible MIDI1), and project
export. The Project Clip action selects original authored UMP intent only.
For submitted calls, use **Record submitted native output** on the native MIDI
panel. A stopped SDK recording can produce a MIDI2 Clip or a single-group
SMF1 file with a timing and loss report. Changing the draft settings leaves
the last successful file and its report available under their original format
and group. Canceling preparation or encountering a capacity error preserves
that pair. Discarding the recording also discards the prepared pair. `createRecordingExportSource({protocol: 'ump'})` yields a
bounded owned prefix containing original words, attribution and captured tempo.
The worker independently validates rows, output/connection/route identity, clock
order and the selected route. Each Clip contains one endpoint connection; equal
packets and intentional unisons remain separate. Backwards score clocks require
a separate clock segment, and unmapped times refuse export. This source is an
authored score recording, not the physical-take timeline projection.

Choose retained beat positions or recording-boundary rebasing using **MIDI file
timing**. Clip uses 960 PPQ and reports nearest-tick quantization. Choose either
captured transport tempo or original Flex tempo at the file origin. Captured
transport boundaries create labelled derived Flex tempo packets, rounded to the
format's 10 ns per quarter unit. Original Flex tempo must be the first selected
packet at the exact origin beat. A later beat that rounds to tick zero cannot
supply that declaration. The report counts quantized tempo rows and distinct
source times that collapse to the same tick.
Initial meter and trailing duration remain unobserved unless retained in the
source; no meter or release packets are invented to repair note boundaries.

**Save Clip manifest** explicitly downloads optional JSON beside the prepared
Clip. It contains source identities, per-packet attribution, output identity,
coverage, quantization, the selected ExportPlan and a SHA-256 binding to the exact
Clip bytes. Capture completeness and unverified note-boundary coverage are
separate. This manifest is external to UMP. Downloading it preserves the prepared
Clip for Retry file; replacement/discard retires both artifacts. Failed or canceled
preparation keeps the previous pair.

**Inspect Clip** validates a selected file in an admitted worker before exposing
it as a prepared, unchanged file. Setup, SysEx and notes remain data. Inspection
does not change the project, physical world or output devices, and does not
implement playback/project import. Invalid files retain the previous artifact.

`MidiClipFile.js` encodes and decodes the published
[MIDI Clip File v1.0](https://amei.or.jp/midistandardcommittee/MIDI2.0/MIDI2.0-DOCS/M2-116-U_v1-0_MIDI_Clip_File_Specification.pdf)
wire structure using the existing
[UMP v1.1.2](https://amei-music.github.io/midi2.0-docs/amei-pdf/M2-104-UM_v1-1-2_UMP_and_MIDI_2-0_Protocol_Specification.pdf)
packet codec. These APIs require original UMP words. Promoting a captured MIDI1
value cannot recover its discarded resolution or establish MIDI2 capture evidence.

`encodeMidiClipFile` accepts explicit `ppq` (1–65535), `configurationEndTick`,
`endTick`, optional `configuration` and required `sequence`. Each event section
uses `Float64Array ticks`, `Uint32Array offsets` and `Uint32Array words`; offsets
have one more entry than ticks and delimit complete packets. Ticks are safe,
nonnegative, ordered integers. Equal-time presentation order is unchanged.
The configuration and sequence have separate origins; the latter begins at Start
of Clip. Explicit end ticks preserve setup duration and trailing sequence silence.
Tempo/meter Flex words retain their original values, without rewriting ticks or
using current UI tempo. A configuration tempo, when present, is first at zero;
its optional meter immediately follows at zero.

The writer owns resolution, clockstamp and Start/End messages. It writes the
eight-byte file signature followed by big-endian UMP words. Gaps beyond the
20-bit clockstamp range insert NOOPs between clockstamps, including gaps before
Start and End. It preserves all packet words, groups, MIDI2 note/release values,
per-note controls and supported multipart SysEx/Flex data. Unknown packets remain
opaque data. Attribution and endpoint IDs belong in an external manifest, never
invented Clip fields. The caller must select one endpoint/epoch before encoding;
group numbers alone cannot distinguish endpoints.

`decodeMidiClipFile` validates the complete structure before returning owned
columns and a report. It accepts shared clockstamps for simultaneous payloads,
requires distinct marker clockstamps, checks section order, packet framing,
multipart completion and the final file boundary. It never invokes a transport
or configures hardware. Property Exchange is refused. Untimed Set Profile On
prefaces are explicitly unsupported; timed copies are refused rather than moved
or silently omitted. Imported unknown messages are retained as data.

Both APIs snapshot owned fixed buffers before their first yield and reject
shared/resizable inputs. File size is at most64MiB, with at most262144 decoded
payload packets including gap NOOPs; callers may lower these limits. Preparation
preflights exact output growth and charges copied columns, output and a bounded
multipart workspace. It checks cancellation between yielded slices. The
`encode-midi-clip` and `decode-midi-clip` jobs require an admitted dedicated worker
and transfer the resulting byte buffer or six owned columns through the existing
paged result owner. They do not fall back to parsing large files on the UI thread.

Independent file tests use pinned development-only `jzz-midi-smf@1.9.9` and its
`jzz@1.9.6` API. Fixtures compare exact UMP words/ticks in both directions, precise
elapsed tempo timing, multiple groups,16-bit release velocity, per-note bend,
simultaneous unisons, tempo/meter changes, maximum delta splits, malformed input
and deterministic re-export. Original authored-source projection, optional
attribution and desktop Clip controls are now integrated. Physical-take MIDI1
revoice now covers a single closed semantic epoch. Broader physical-take target
policies, submitted UMP capture, complete compatibility loss reports and the
remaining unsupported Clip features/DAW retention still keep #1093 open. No DAW
or hardware receiver qualification follows from these file-reader checks.

## Automated file-delivery coverage

Playwright drives trusted Save clicks, picker cancellation and retry, unsupported
picker fallback, and controlled permission/write/close failures. The successful
file sink is a real browser origin-private FileSystemFileHandle and writable;
read-back must match the actual anchor download and prepared SHA-256. Failed
transactions abort without replacing the existing origin-private file. Pending
write acknowledgements retain their source lease after cancellation until they
settle. These cases preserve the prepared artifact and live world/project.

Picker outcomes are controlled at the browser API boundary. This qualifies the
application and real browser filesystem behavior; it does not qualify a native
operating-system dialog, user filesystem grant, physical disk fault or power-loss
durability. Automated browser checks use Playwright throughout.
