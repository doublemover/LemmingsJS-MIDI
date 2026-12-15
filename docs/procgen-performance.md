# Procgen cloud measurements, 2026-10-07

These are bounded, rendering-free Node v24.19.0 Linux runs with seed 42,
OHNO brick art, the checked-in mined recipes, and real Lemming/action/mask code.
They are measurements from one cloud machine, not browser smoothness claims.
The headless probe passes no sprite provider, so it also excludes cosmetic
appearance/transition work, sprite-frame decoding and audio synthesis.

| Lanes | Workload | Ticks | Spawned / alive | Time | Actor steps/s | Shared recipe cache | Sparse edits |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Repeated cohorts | 5,000 | 93 / 89 | 0.20 s | 1.12 million | 1.43 MB | 0.16 MB |
| 32 | Repeated cohorts | 3,000 | 1,792 / 1,775 | 2.22 s | 1.21 million | 1.43 MB | 2.80 MB |
| 1,024 | Repeated cohorts | 600 | 11,776 / 11,776 | 2.92 s | 1.25 million | 1.43 MB | 14.15 MB |
| 1,024 | First cohort only | 5,000 | 1,024 / 1,024 | 3.56 s | 1.44 million | 1.43 MB | 9.33 MB |

A later bounded challenge-cache/empty-cascade-scan optimization reproduced the
1,024-lane/600-tick state exactly in 2.70 s (1.35 million actor steps/s), with
2,048 cached challenges. This is one rerun, not a statistically controlled speedup.

No stalls occurred in these probes. Minimum lane-frontier distances were 3,690,
2,074, 359, and 2,669 pixels respectively. Traffic runs are not casualty-free:
the one-lane case had four out-of-world deaths, and the 32-lane case had 17 unsafe
falls. The short 1,024-lane repeated-cohort probe is not long-run survival proof.
RSS ranged from about 75 MB to 175 MB across this process sequence; garbage
collection and retained resources make this different from incremental cost.

All ten available art families additionally passed 32 independent actors ×
5,000 fixed ticks at seed 42, with every actor alive, no stalls, and minimum
forward distance above 2,000 pixels. Every one of the 96 admitted recipes also
passed 5,000 real-action ticks with a single isolated actor at seed 42, all alive
and progressing. Source recipe screening is still local;
this is not a universal solvability claim for every seed, cohort or future edit.

## Policy comparison

The original AI from commit 059a4cab is preserved unchanged (apart from its import
path) in the test fixture. Both policies run on the same real Level,
LemmingManager, original action classes, pack masks and bounded geometry:

- Retired blocker: original remains blocking for 600 ticks. Revised policy makes
  one safe builder reassignment and reaches the 155-pixel goal in 382 ticks.
- Shallow-step/left-edge loop: original remains blocked for 600 ticks. Revised
  policy reaches the goal alive after reassessment.
- Pit: original repeatedly bashes before reaching the wall, then digs and dies
  at tick 166. Revised policy waits for useful proximity, bashes once, and
  reaches the goal alive at tick 182.

## Limits and reproducibility

Use the commands in [procgen.md](procgen.md). CLI default is the repeated-cohort,
real-art workload; first-cohort and analytic comparators require explicit flags.
The harness reports admitted spawns and failures instead of silently calling
removed actors survivors. The bounded renderer test verifies a 300×150 visible
buffer and two visible actors in a 1,024-lane world, but uses a mocked canvas.

Live Chromium/Playwright QA was blocked by cloud execution restrictions, and the
available cloud browser rejected loopback navigation. No restrictions were
bypassed. The updated E2E and capture targets still need a permitted preview
run; screenshots, audible listening and live frame times remain unverified.

### Completed actor publication

The shared actor projection publishes immutable scalar DTOs with separate physical
rows and musical lane membership, stable identity, numeric actions, draw bounds,
and the exact pending physical batch identity. Live render objects remain private
and may be resolved only against the current completed revision. Camera, CCTV,
observation and drawing readers use explicit leases. A retired version stays
charged until its last lease releases, including renderer disposal. Four versions,
16 readers and a 16 MiB local ceiling bound retention; admission failures are
reported as dropped publications, never as a partially updated frame.
When two versions would exceed the limit but the replacement fits alone,
the publisher can release an unleased current version before building the next.
Cached lookups stay unavailable if that build fails. A leased frame retains
its reservation until release. A single frame larger than the limit still
requires a smaller scene or a different projection representation.

`scripts/bench-actor-projections.js` contains deterministic 8/128/1024-lane
reference/indexed comparisons and a dirty-row candidate measurement. It reports
p50/p95/p99 and owner counters. Draw rows and the bounded wide-sprite list are
constructed in the same actor publication pass. Camera-only queries use those
immutable rows; diagnostic retained counts do not traverse all lanes. Rejected
publication after an appearance, geometry or world change cannot expose the old
frame as current. Existing leases retain their original immutable facts.

The 1,000-iteration run after 100 warmup publications visits 32 draw candidates
(33 at p99 in one sparse-dirty case) for eight visible rows at every lane count.
Draw-query p50/p95/p99 in milliseconds for the fully dirty cases is
8 lanes: 0.0026/0.0064/0.0141, 128: 0.0036/0.0058/0.0088, and
1,024: 0.0053/0.0072/0.0100. Those timings include counter reads. Draw queries
publish zero additional projection versions. Estimated retained bytes are
55,488/872,448/6,972,416, with twice those amounts during publication replacement.
These are conservative admission estimates and publication counts, not sampled
V8 allocation counts or browser frame-rate guarantees. The dirty-row candidate
remains experimental.

The grouped 61-case Node cohort passes geometry, reference leaders/actions,
lease pressure, restore, camera/CCTV and real batch/intent/checkpoint equivalence.
Six native desktop cases pass unchanged recovery/effect pixel behavior and a
live actor iterator trap during rendering and CCTV queries. Native dimensions
are at least 1920x1080. The source-bound continuation329 receipt records commands,
results and limits; acoustic behavior remains separate qualification.

Continuation330 adds non-materializing contact reads through resident/cold edits,
retained source descriptors, partial growth and authored score masks. Source
generation/restoration traps pass in actual Node worlds and the native instrument.
The follow-up also exercises a real worker round trip of a held projection and
resource-adapter failures; copied worker data cannot mutate the held source, and
failed retirement remains charged. Projection, edit retention and lane observation
reach100% scoped lines/functions. The77 distinct affected Node cases pass across
the final grouped run and one added cache-pressure regression; two native desktop
cases pass. V8 allocation profiling and browser frame-time gates remain future
performance investigations, separate from the reported publication counters.

### Authored edit propagation

Canonical commands carry non-retaining source identity and changed-lane metadata.
ID-to-position indexes survive nonstructural lane-array replacements; document
and touched-lane revisions advance independently. Scalar edits preserve pattern,
instrument and automation identity, and semantic no-ops retain the original
project. Pattern derivation updates solo state and routing only for relevant
changes; causal performance recording builds sparse lane upserts. Visible row
patching leaves unrelated controls and gestures mounted.

The plain lane-array container still copies up to 1024 references per edit. It is
not a persistent-vector implementation or a measured constant-time guarantee.
Import, structural edits, history movement and explicit full exports intentionally
retain whole-document validation. Ordinary preferences coalesce at 250 ms and
encode through admitted background jobs; one active revision and the latest
pending revision are retained. Worker structured-clone and localStorage native
write costs remain measurable boundaries, not claimed zero-cost operations.

Continuation332 carries non-retaining trusted lane-change identity into physical
mix synchronization. Unrelated canonical edits reuse mix states and source
declarations; gain/pan/mute/solo edits update only affected rows while the global
solo-suppression mode is unchanged. Entering/leaving that mode, structural edits,
unproven collections and skipped ancestry still perform full validation/rebuild.
Unchanged lane views retain current global revision metadata. Macro performance
capture is derived only while a take is arming, recording or finalizing.

The1000-edit mechanical8/128/1024-lane probe alternates500 label edits with500
actual gain/pan changes. Every size creates500 mix-state rows, skips500 unrelated
collections and performs no full rebuild after warmup. Indexed mix p50/p95/p99
milliseconds are0.0005/0.0017/0.0043,0.0005/0.0007/0.0010 and
0.0006/0.0009/0.0013; the1024-lane full reference is0.0983/0.1636/0.2282.
These are reducer/mix-owner measurements and counted state-row allocations,
not end-to-end controller/view/persistence latency or V8 allocation profiles.
All144 affected Node cases and six desktop browser cases pass, including actual
8/128-lane ownership, solo transitions, unchanged physics/output and existing
field/IME/row/launch behavior. #985 remains open for navigation/view and full
controller/persistence measurement against its named task budget.

Continuation333 fixes large authored startup ownership without increasing the
small journal metadata quota. The project uses an owned copy through the existing
authored snapshot verifier (four million object nodes, depth48,262144 properties
per node); only verified immutable subtrees may be shared. Unsealed input remains
mutable and detached. Metadata retains its8MiB/300000-value bound. No intermediate
whole-project JSON string is needed for this ownership transfer.

Both128- and1024-lane projects with four64-step patterns per lane now resolve,
and172 grouped snapshot/startup/controller/recovery cases plus four native
startup/recipe/document/recovery journeys pass. The explicit browser benchmark
also completes all three lane counts. Controller-edit p50/p95/p99 milliseconds
are0.4/0.5/0.5,0.5/0.6/0.9 and1.4/2.1/2.4 for8/128/1024lanes. MIDI-capture
p99 is1.6/1.7/3.9; simultaneous-launch p99 is10.0/8.6/13.6, with one sample over
16ms in each smaller launch case. The browser reducer/view and synthetic host
exclude real audio, IndexedDB and120Hz scheduling; heap readings were unavailable.
These observations do not close #985's production/controller/persistence gate.

Continuation334 runs the actual instrument controller at8/128/1024lanes with
four64-step patterns per lane and480 scheduled edit/input iterations targeting
120Hz. Every size accepts and records all960 supplied MIDI packets, preserves
physical state and leaves output disabled. Mix state creates only480 changed
rows during those480 gain changes. The target cadence is not a sustained-rate
claim: the1024-lane run accumulates substantial scheduling lateness. Browser
long-task observations also include setup and the deliberately unyielded launch
batch; individual operation timings do not describe the entire main-thread load.

The profile finds actual persistence failures:128lanes exceed the admitted
snapshot-transport footprint, while1024lanes cannot reserve the candidate peak
against the remaining shared budget. These remain failures under #985. Writer
diagnostics now retain requested revision and bounded current-generation error
details; no old document's durability/pending/failure is presented as current.
Missing storage cannot claim a durable write.128 distinct affected Node cases
pass across the grouped controller cohort and added lifecycle regression. The
writer has100% scoped lines; further cleanup-fault paths remain branch followups.

`scripts/profile-procgen-editing.mjs` measures 8/128/1024 lanes with 64-step
patterns, 120 Hz scalar/cell input, actual MIDI ingress/capture and batched launch
acknowledgments. Reports separate latency percentiles, long tasks, heap observations,
index counters and preference durability. This harness is implemented but has not
been run; no 16 ms reference-machine qualification is asserted.

### Incremental recovery

The active world now owns a bounded input/step journal rooted in a checkpoint
captured while its unpublished candidate is quiescent. The checkpoint walker
shares the portable graph codec and yields through named assets, graph nodes and
typed-array elements; it rejects any tick, generation, terrain, command-sequence
or clock mutation across a yield. Later recovery does not walk the live world:
it pins immutable completed journal pages, the accepted authored revision and
current musical state. Accepted and canceled interventions are recorded at their
input boundary, and every step retains its actual event clock, speed and checked
physical identity frontier. Recovery replays into an isolated candidate and
rejects divergence before publishing it.

Base and completed pages encode once in admitted workers. Gzip/UTF-8 binary
chunks carry SHA-256 and declared expansion bounds; only worker-owned encoded
buffers transfer. Two manifests and all newly referenced chunks commit in one
IndexedDB transaction. Readers pin one readonly transaction, then hold decoded
source leases; replaced generation chunks retire only when neither manifest uses
them. A full journal reports an explicit pause-to-compact requirement rather than
claiming an unrecorded tick is durable. Recovery errors preserve the previous
complete generation. The shared browser storage cap may refuse large candidate
or decode peaks, and that refusal remains visible.

The compression APIs are available in workers ([CompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/CompressionStream),
[DecompressionStream](https://developer.mozilla.org/en-US/docs/Web/API/DecompressionStream)).
The implementation has a 4 ms cooperative target, not a measured hard deadline:
individual object enumeration, final component metadata, browser structured-clone,
and an isolated replay physics step are non-preemptible boundaries.
`scripts/profile-procgen-recovery.mjs` separates capture slices, encoding, commit,
reuse, scheduling lateness, heap observations and long tasks for 8/128/1024 lanes.
The new fault-injection and 1000-tick continuation fixtures are written but not
executed; no latency or replay qualification is claimed.

### Indexed physical instruments and completed ensemble evidence

`physical/PickupGates.js` compiles authored world-space segments, polylines and
rectangular bands into bounded 128-pixel cells. A sweep visits candidate cells,
not the actor × gate Cartesian product. Shared vertices have one observation;
arrival owns the boundary, departure and collinear/zero displacement are silent.
A band can enter and exit during one tick. Crossing fractions are derived endpoint
interpolation, never measured sub-tick physics. Occupancy owns an actor/gate voice
until real exit, actor loss, source reset or geometry retirement. Mapping edits
retire old ownership and default to silent membership; explicit edit retrigger
has empty physical ancestry and a named edit cause. Hysteresis, alternating
polarity, ordered crossings, local-coordinate tuning and revisions are portable.
The query and state caps fail explicitly rather than dropping arbitrary actors.

Birth cohort IDs include world, generation and the actual scheduled cohort.
Successful births, missed admission slots and bounded recent cohort records are
separate. Crew origins attach at the real admission boundary. Completed actor
snapshots carry these scalar identities and abilities. Ensemble selectors are
bounded data ASTs, not callbacks; fixed rosters retain missing historical members,
dynamic membership follows completed source coverage, and overflow/exclusive
conflict is not a first-N selection. Fixed roster restore never recaptures a new
actor that happens to reuse a numeric ID. Unknown route predicates remain unknown.

The route atlas requires observed ordered directional markers before using a
segment coordinate. Authored/trace geometry is not itself traversal proof. Shared
entry ambiguity, omitted markers, discontinuity and changed dependent terrain
invalidate comparisons. Qualified route arc pixels, elapsed lap ticks and measured
movement remain separate quantities. Coordinate and marker state is included in
causal engine checkpoints; take preflight requests physical-domain boundary data.
The implementation is bounded and source-reviewed, **not runtime-qualified**.
`bench-physical-query-plan.mjs` implements an all-gates reference comparison and
16/256/1024-gate candidate/tail profile; it has deliberately not been executed.

### Physical rhythm responses

`physical/RhythmicResponses.js` interprets observed arrivals, canonical blocker
contacts, actual work operations and flight arcs. Arrival estimators use simulation
ticks (fractional pickup interpolation is labeled), keep opposing streams apart,
and retain typed route-distance unknowns rather than substituting screen distance.
A declared density clamp suppresses arrivals without filling gaps. Local one-shot
gates can follow measured intervals; the current four-second sink contract reports
any duration truncation in the sink receipt instead of rewriting source timing.

Work facts now distinguish numeric action frame, operation phase, actual completed
cycle ordinal, attempted/changed cells, protected work and builder warnings.
Action cycles are counted at real frame wrap, not inferred from SFX count. The
three initial dig rows remain three facts; phase grouping preserves all source IDs.
Scraped work owns one action-scoped voice and coalesces unchanged intensity.
Blocker response state can alternate, mirror or apply a modulo motif, with separate
walker/blocker roles rooted in one canonical contact and no physical fan-out.

Flight state begins at the actual falling transition, carries through parachute
opening (including upward travel), and ends on safe landing, interruption or
terminal loss. It records distance proxies, not mass/energy claims. Continuous
pitch uses bounded actor-owned updates; landing strikes are separately selectable.
All estimator, motif and arc interpretation state travels with causal checkpoints.
Candidate restores validate all interpretation owners before swapping live state.
These regressions are authored but not run; acoustic, dense-scene and lifecycle
qualification remains deferred. Ratio-fold/delayed arrival modes and the deeper
performer editors are separate remaining implementation work, not claimed here.

Action voices now declare entry/motion/contact admission, same-action reentry,
release/legato/crossfade transitions, tick-based maximum hold, and bounded changed
expression mappings. Deferred admission retains the original action cause and the
actual triggering motion/contact. Legato preserves onset identity and links action
instances; crossfade lowers to owned native/sample/worklet attack and release
ramps (linear envelope transition, not an equal-loudness claim). Maximum hold is a
safety release, never a periodic retrigger. Pending admission and held expression
state participate in transactional checkpoint restore.

Canonical lane transfers support carry, revoice, release-and-attack and silent
handoff. They retain actor identity and ancestry, release the prior route before
replacement, and silence unavailable/muted destinations. Repeated crossings use a
bounded root voice identity rather than an ever-growing chain of IDs. Physical
multi-stripe movement publishes one synchronized destination, not inferred swept
stripe crossings. Native transition behavior is implemented but unqualified;
external endpoint capability negotiation and the full mix/visual controls remain
separate work.

### Pan control during native desktop zoom

Run `node scripts/profile-workstation-drag.mjs --name=rook --out=.tmp/pan-drag.json` with a fresh output path. Each drag sends 240 trusted pointer moves over four seconds. Escape cancels the gesture. The [Chromium report](validation/workstation-active-drag.json) records eight mounted lanes and ten registered display surfaces with 8, 64 and 1,024 total lanes. Browser zoom changed the viewport from 3,984 × 2,305 to 1,992 × 1,152. Every move retained pointer capture and all six cancellations preserved the project and paused world tick. No MIDI access or output occurred.

| Total lanes | Scheduler p95 at 100% | Scheduler p95 at 200% | Pointer to next callback p95 at 100% | Pointer to next callback p95 at 200% |
| --- | ---: | ---: | ---: | ---: |
| 8 | 1.2 ms | 0.9 ms | 0.9 ms | 0.5 ms |
| 64 | 0.9 ms | 0.8 ms | 0.5 ms | 0.4 ms |
| 1,024 | 0.9 ms | 0.9 ms | 0.5 ms | 0.6 ms |

The scheduler reported 39–41 frames per case after excluding startup. No entries fell out of its ring during measurement. The pointer interval begins inside event delivery and ends in the next animation callback. It excludes input queueing, compositor work and physical presentation. These paused editing cases met the proposed scheduler target. The [moving actor workload](validation/desktop-actor-output-parity.json) uses a separate protocol and still has slower cases.

### Display timing and effect tails

The [12-case actor replay](validation/workstation-actor-tails.json) in Chromium at 2,560 × 1,440 kept eight rows mounted across 8, 64 and 1,024 lanes. The four modes were effects disabled, enabled, delayed presentation, and stationary actors with alternating mute and bypassed delay tails. Physical batches, musical intents and output receipts matched within each lane count. The last mode observed 54 muted frames and 54 tail frames per scene with no residual movement on the other channels. Replacing the graph cleared all 128 actor mailboxes and the 8 MiB history charge.

Scheduler p95 was 0.5–0.9 ms, measured after fixture setup. These intervals exclude startup and differ from the earlier whole-session distributions. Canvas submission p95 was 3.1–19.5 ms, with the slowest case on delayed 1,024-lane presentation. Reproduce with `node scripts/profile-actor-display.mjs --name=rook --out=.tmp/actor-tails.json`. The actor source samples are synthetic and the sink is in memory.

The separate [native convolution case](validation/workstation-room-tails.json) measures each graph's input and wet output through its own analyser at 48 kHz. After 180 ms of replacement the previous graph had zero input and a wet peak of 0.000539. The active graph had input 0.100 and wet peak 0.000350. Both wet outputs were zero 200 ms after Panic. Neither shared room return identifies an individual actor.

### Worker transfer and exact command retries

The worker accepts a command once per sequence. A retained retry must match
the original command, tick, generation and document revision, even after
the requested tick has passed. A conflicting retry refuses only that request.
The bounded receipt history holds at most 256 entries and 4 MiB of command
identity estimates. A retired sequence cannot execute again. A failed required
consumer still pauses the simulation.

Packets with at least 64 lanes can encode the fixed fields of completed lane,
crew, actor and birth cohort rows by position. The general encoding remains
available for other shapes. The decoder restores all property names and order,
then validates and freezes the complete packet. No worker or reader needs a
prior frame to decode the next packet.

The [desktop run](validation/authoritative-worker-delivery-dec15.json) used
32 steps and one deliberate 100 ms main-thread stall. The 8- and 128-lane
workstation runs had 0 and 5 missed step deadlines. At 1,024 lanes, the
512 MiB budget refused admission and preserved the source. A separate 1 GiB
run transferred 47,356,415 bytes instead of 59,859,711 in the
[earlier run](validation/authoritative-worker-delivery-dec14.json), retaining
59,812 facts and 2,058 intents. It missed all 32 step deadlines and retired
to zero residual bytes. This result does not qualify default worker playback.

The [paired comparison](validation/simulation-packet-comparison.json) uses
the later fixed-field decoder. It alternates plain and packed transfers of
the same snapshots and checks their exact decoded JSON. Across 40 measured
1,024-lane snapshots, packed bytes fell from 86,316,518 to 68,705,660.
Encode plus decode p95 fell from 152.9 to 135.9 ms, while p99 increased from
158.1 to 165.4 ms. The 8-lane control uses identical encoding in both modes.
Those timings illustrate host variability. Use
`node scripts/bench-simulation-packets.mjs --name=rook --out=.tmp/paired.json`
and `node scripts/profile-authoritative-delivery.mjs --name=rook --output=.tmp/delivery.json`
with new file paths. The browser command reports a nonzero exit when the
default ledger cannot admit every case.

### Compact motion and support facts

The second packet format also encodes ordinary completed motion and support
facts by position. It shares batch identity and preserves each event ID,
sequence, coordinate and contact qualification. A command ID, a new field,
a nonstandard surface cell or a different batch identity keeps that fact in
its original form. Other facts in the same batch can still use compact rows.
The consumer accepts both row versions and plain packets, then validates
and freezes each complete decoded tree.

The [paired fact comparison](validation/simulation-fact-packet-comparison.json)
alternated plain and compact encoding on 40 measured snapshots per workload.
All three physical hashes match the earlier snapshot comparison. The times
below include encoding and immutable decoding in Node 20. They exclude
simulation, worker scheduling, delivery, rendering and audio.

| Lanes | Plain bytes | Compact bytes | Plain median / p95 / p99 (ms) | Compact median / p95 / p99 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 685,384 | 685,384 | 0.24 / 0.41 / 3.56 | 0.26 / 0.86 / 20.68 |
| 128 | 10,709,663 | 4,327,338 | 4.27 / 24.69 / 37.48 | 2.75 / 17.42 / 39.83 |
| 1,024 | 86,316,518 | 35,253,775 | 37.55 / 66.82 / 74.49 | 22.82 / 44.67 / 48.98 |

The identical 8-lane encodings illustrate timing noise. The 128-lane p99
increased in this sample. The 1,024-lane median alone exceeds a 20 ms step.
The compact format leaves the allocation limits and opt-in policy unchanged.

### Dense worker packets

Version 3 represents ordinary untagged terrain by revision and the two actor
abilities by flags. Common motion and support rows omit an event ID only
when it exactly matches the batch ID plus sequence. Tagged terrain, custom
IDs and unknown evidence keep their original values. Each packet still
decodes independently. The decoder accepts plain packets and both earlier
row versions, and enforces the same structural budget after expansion.

The [paired Node 20 run](validation/simulation-dense-packet-comparison.json)
checked every decoded snapshot and reproduced all three previous physical
hashes. Times include encoding and immutable decode across 40 measured ticks.
The comparison uses the plain encoder on the same inputs within this run.

| Lanes | Plain bytes | Packed bytes | Plain median / p95 / p99 (ms) | Packed median / p95 / p99 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 8 | 685,384 | 685,384 | 0.21 / 0.32 / 0.39 | 0.20 / 0.32 / 0.38 |
| 128 | 10,709,663 | 2,879,823 | 3.37 / 4.36 / 4.52 | 1.95 / 3.49 / 3.78 |
| 1,024 | 86,316,518 | 23,630,373 | 22.59 / 32.99 / 34.48 | 13.06 / 19.59 / 26.36 |

In the [installed desktop run](validation/authoritative-worker-dense-delivery.json)
both 8 and 128 lanes missed zero simulation step deadlines. Their ordinary
round-trip p99 was 15.3 and 13.4 ms respectively. The 512 MiB shared budget
refused the 1,024-lane candidate before replacement, preserving the source.
The command therefore exits with status 1. The separate 1 GiB benchmark
delivered 59,812 facts and 2,058 intents in 25,764,080 bytes. It acknowledged
32 batches, rejected a conflicting retry, recognized an exact duplicate
and released all reservations. It missed 11 of 32 simulation step deadlines.
Ordinary round-trip median, p95 and p99 were 29.9, 58.5 and 59.5 ms. These
exclude one deliberate 100 ms main-thread stall. The consumer acknowledged
that batch after 107.1 ms. Dense default playback remains unqualified.
