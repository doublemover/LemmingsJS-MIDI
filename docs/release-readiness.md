# Release Readiness Checklist

Run `npm run release-readiness` to check the document structure. The separate
`npm run qualify:release` command checks the desktop headless profile. CI collects
the current revision's evidence from the validation jobs and writes a compact
`desktop-release-qualification` artifact on success or failure. An absent report
blocks qualification. A failed job or mismatched artifact fails the profile.

For a local replay, use a clean checkout of the tested revision. Download the
workstation source and browser receipts, lifecycle and native audio profile
receipts, both codec reports and benchmark receipts into separate directories
named after the artifacts under `.tmp/release-evidence/`. Put the workflow's
job results in `jobs.json` in that directory using the GitHub needs format.
Run `npm run qualify:release`. A different build, including a different optional
stretch core, requires its own run.

The profile covers the measured browser workflows, runtime identities,
acknowledged origin-private writes, synthetic benchmark and codec corpus.
Physical MIDI, native picker dialogs, acoustic output, listening, hardware GPU
acceleration and assistive technology remain untested by this profile.

## Compatibility
- [x] MCP semantic tool surfaces (`game`, `editor`, `interact`) verified against `docs/mcp/protocol-v2.md` and `docs/mcp/README.md`.
- [x] Runtime/browser fallbacks validated for WebMIDI, OffscreenCanvas, ImageBitmap, and worker/offscreen render paths.

## Migration
- [x] MCP tool naming is hard-cut to shipped underscore names only.
- [x] Persisted storage migrations were replayed on existing local data for editor and MIDI settings.

## Performance
- [x] Bench smoke gates pass (`npm run bench-smoke`) with no threshold regressions.
- [x] Long-session gate logic is validated in CI tests (`test/bench-long-session.test.js`) and soak script is available for staged runs (`npm run bench-long-session-soak`).

## Accessibility
- [x] MIDI expressive controls keep keyboard navigation, labels, and focus behavior on the supported desktop. Actual assistive technology remains a separate review.
- [x] MIDI mapping and audition controls expose deterministic automation hooks for E2E coverage.

## Runtime Controls
- [x] Runtime query controls were exercised (`rollbackAll`, `rollbackRenderPresent`, `rollbackHistoryCodec`).
- [x] MCP surface gating is controlled only by `LEMMINGS_MCP_SURFACES`.
