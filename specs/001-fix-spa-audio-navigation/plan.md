# Implementation Plan: Sidebar Audio Navigation Reliability

**Branch**: `001-fix-spa-audio-navigation` | **Date**: 2026-04-17 | **Spec**: [/Users/a.zaki/StudioProjects/SaveZone/specs/001-fix-spa-audio-navigation/spec.md](/Users/a.zaki/StudioProjects/SaveZone/specs/001-fix-spa-audio-navigation/spec.md)
**Input**: Feature specification from `/specs/001-fix-spa-audio-navigation/spec.md`

**Note**: This plan covers the YouTube watch-page lifecycle fix that keeps
SaveZone audio mode reliable across repeated same-tab transitions, including
sidebar navigation and autoplay advances.

## Implementation Status

**Complete**: 2026-04-17. All tasks implemented and validated. Same-tab sidebar and autoplay transitions now reliably enter audio mode without requiring page refresh. See `quickstart.md` for validation results.

## Summary

Stabilize same-tab YouTube watch-page transitions by moving `content.js` to an
explicit playback-session model: each navigation creates a new owned session with
its own teardown, diagnostics, retry eligibility, and media instance. The design
keeps the local `/stream/{video_id}` engine contract unchanged, replaces implicit
global media reuse with session-scoped ownership, and adds a repeatable manual
regression matrix for fresh load, refresh, autoplay, repeated sidebar hops, and
failure recovery.

## Technical Context

**Language/Version**: JavaScript for Chrome MV3 extension runtime; Python >=3.9 for local engine  
**Primary Dependencies**: Chrome Extension APIs, FastAPI, uvicorn, yt-dlp, imageio-ffmpeg  
**Storage**: `chrome.storage.local`, `sessionStorage`, and in-memory per-tab runtime state  
**Testing**: `pytest` for engine/runtime scripts plus manual watch-page regression validation in Chromium  
**Target Platform**: Chromium-based browsers on YouTube watch pages with local engine on `127.0.0.1:8000`  
**Project Type**: Browser extension plus local web service  
**Performance Goals**: Successful same-tab transitions continue audio playback without refresh; failure state becomes visible within 5 seconds; manual regression must pass across at least 10 consecutive same-tab transitions  
**Constraints**: Preserve local-first architecture, keep existing stream endpoint shape stable, avoid broad media-error suppression, no page refresh as normal recovery, same-tab lifecycle only  
**Scale/Scope**: Single-tab watch-page lifecycle reliability for repeated sidebar and autoplay transitions; download workflows and cross-tab synchronization remain out of scope

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Local-first boundary preserved: Pass. `content.js` lifecycle ownership changes
  stay in the extension while `server.py` continues to own stream extraction and
  response generation.
- Navigation ownership defined: Pass. Each same-tab watch-page transition will be
  represented by one `PlaybackSession` owner responsible for token/generation,
  timers, retries, listeners, UI sync, and media instance teardown.
- Fail-safe handoff defined: Pass. Native video block/unblock, overlay/miniplayer
  state, and user-facing recovery remain part of one explicit transition state so
  failed startup ends in a deliberate error state rather than a partial handoff.
- Regression coverage defined: Pass. Plan includes manual validation for fresh
  load, full refresh, autoplay advance, back/forward when relevant, and at least
  10 repeated same-tab transitions including sidebar hops.
- Diagnostics defined: Pass. Active session identifier, lifecycle phase, retry
  reason, and recovery action become the canonical debug signals.

## Project Structure

### Documentation (this feature)

```text
specs/001-fix-spa-audio-navigation/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── stream-endpoint-contract.md
│   └── watch-page-session-contract.md
└── tasks.md
```

### Source Code (repository root)

```text
content.js
background.js
popup.html / popup.js / popup.css
advanced.html / advanced.js / advanced.css
player/
├── player.html
├── player.js
└── player.css
server.py
run_engine.sh
start_audio_engine.sh
manifest.json
tests/
├── test_integration.py
├── test_server_lifecycle.py
├── test_health.py
└── ...
```

**Structure Decision**: Primary changes stay in `content.js`, with no planned
contract changes in `server.py`. Planning artifacts define the session model,
engine contract expectations, and manual regression workflow so implementation can
focus on one content-script file plus any adjacent tests or docs updates.

## Implementation Order (Executable Sequence)

This is the intended implementation sequence so work can be executed without
guessing. Each step includes the primary code anchor(s) where the work lands.

### Implementation Detail Index (Docs To Consult While Implementing)

- Session concept + rationale (why we’re doing this): `research.md` (Decisions 1-5)
- Session state machine + required fields: `data-model.md` (`PlaybackSession`, `RecoveryState`, `WatchPageControlsState`)
- Session invariants + required diagnostics: `contracts/watch-page-session-contract.md`
- Engine contract invariants: `contracts/stream-endpoint-contract.md`
- Manual regression steps and expected outcomes: `quickstart.md` (Scenarios 1-5)

1. Establish the session owner and teardown boundary
   - Anchor navigation entry: `content.js:752` (`handleNewVideo`) and
     `content.js:760` (`doHandleNewVideo`)
   - Anchor token/abort cleanup: `content.js:171` (`invalidateNavigationRequest`),
     `content.js:164` (`abortActiveStreamRequest`)
   - Expand teardown: `content.js:182` (`cleanupNavigationArtifacts`) should
     become "cleanup everything session-scoped", not just error overlay removal.
   - References (what “done” means):
     - `contracts/watch-page-session-contract.md` ("Session Invariants", "Invalid States", "Required Diagnostics")
     - `data-model.md` ("PlaybackSession" fields + "State Transitions")

2. Make audio playback session-scoped (fresh media per transition)
   - Anchor player creation: `content.js:2402` (`initAudioPlayer`)
   - Anchor media session wiring: `content.js:2283` (`updateMediaSession`)
   - Required migration checklist for the new per-session media instance:
     - playback speed state (`applyPlaybackSpeed`) stays correct
     - progress + heartbeat signals remain correct
     - overlay/miniplayer bindings use the active session only
     - stale event listeners do not survive across sessions
   - References (why this is the primary suspected root cause):
     - `research.md` (Decision 2: fresh `Audio()` per session)
     - `contracts/watch-page-session-contract.md` ("Handoff Rules", "Invalid States")

3. Move startup + retries under session ownership
   - Anchor startup pipeline: `content.js:2635` (`processCurrentVideo`)
   - Anchor source swap / seek: `content.js:2310` (`setAudioSourceAndSeek`)
   - Anchor retry scheduling: `content.js:2627` (`scheduleVideoRetry`)
   - Ensure any delayed callback (timeouts, abort handlers, media events) proves
     it still belongs to the active session before mutating UI/state.
   - References (what must be session-scoped):
     - `data-model.md` (`streamRequestState`, `reconnectAttempts`, `status`)
     - `contracts/stream-endpoint-contract.md` ("Client Expectations For This Feature")

4. Make failure recovery deterministic and spec-aligned
   - Anchor error UI: `content.js:1206` (`showConnectionError`)
   - Anchor retry action: `content.js:1345` (Try Again -> `processCurrentVideo`)
   - Anchor fallback action: `content.js:1356` (Watch Video Instead ->
     `turnOffAudioModeFromError`)
   - Anchor native resume: `content.js:1427` (`removeAggressiveBlock(resumeTime)`)
   - Ensure "Watch Video Instead" resumes native video from the captured position.
   - References (what recovery must guarantee):
     - `spec.md` (User Story 2, FR-006 to FR-009, SC-003)
     - `contracts/watch-page-session-contract.md` ("Handoff Rules" rows for retry + normal video)
     - `data-model.md` (`RecoveryState.resumeTime` and behavior rules)

5. Prove the fix with the manual regression matrix
   - Primary checklist: `specs/001-fix-spa-audio-navigation/quickstart.md:19`
   - Hard requirement: 10 consecutive same-tab transitions (sidebar + autoplay)
   - Ensure failure scenario is reproducible (engine stop or request blocking).
   - References (what to run and how to force failures):
     - `quickstart.md` (Scenarios 1-5)
     - `spec.md` (SC-001 to SC-004)

## Traceability Map (Where The Plan Lands In Code)

| Concern | Current code anchor(s) |
|--------|-------------------------|
| Same-tab transition detection | `content.js:752`, `content.js:760` |
| Token invalidation + abort | `content.js:171`, `content.js:164` |
| UI artifact cleanup | `content.js:182` |
| Native video block/unblock | `content.js:1377`, `content.js:1427` |
| Stream fetch contract usage | `content.js:1498` (`fetchStreamUrl`), `server.py:694` (`GET /stream/{video_id}`) |
| Source load + seek | `content.js:2310` |
| Audio element lifecycle | `content.js:2402` |
| Mid-stream reconnect retry | `content.js:2627` + `content.js:2402` error handler |
| Explicit error state UI | `content.js:1206` |

## Complexity Tracking

No constitution violations are planned. The design intentionally reduces
complexity by consolidating existing scattered lifecycle ownership into one
navigation-scoped playback session instead of layering more global exceptions on
top of persistent shared state.
