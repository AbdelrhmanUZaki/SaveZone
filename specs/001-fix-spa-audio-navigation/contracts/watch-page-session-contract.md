# Contract: Watch-Page Playback Session

## Purpose

Define the internal UI contract for how one same-tab watch-page transition owns
SaveZone playback, visible controls, retries, and recovery.

## Session Triggers In Scope

- Initial watch-page load
- Full refresh
- Sidebar recommendation selection
- Same-tab autoplay advance
- Back/forward navigation when it results in a new watch-page video
- Manual retry from the explicit error state

## Current Implementation Anchors (So Refactors Are Grounded)

- Navigation detection entrypoint: `content.js:752` (`handleNewVideo`) and
  `content.js:760` (`doHandleNewVideo`)
- Token invalidation + abort: `content.js:171` (`invalidateNavigationRequest`) and
  `content.js:164` (`abortActiveStreamRequest`)
- Startup pipeline: `content.js:2635` (`processCurrentVideo`)
- Source load / seek: `content.js:2310` (`setAudioSourceAndSeek`)
- Player wiring (currently global `audioElement`): `content.js:2402`
  (`initAudioPlayer`)
- Explicit error UI and actions: `content.js:1206` (`showConnectionError`),
  `content.js:1345` (Try Again), `content.js:1356` (Watch Video Instead)
- Native block/unblock: `content.js:1377` (`applyAggressiveBlock`) and
  `content.js:1427` (`removeAggressiveBlock`)

## Session Invariants

- Exactly one active `PlaybackSession` may control watch-page audio startup at a
  time.
- Only the active session may:
  - commit new stream metadata,
  - start or resume the current media instance,
  - update overlay/miniplayer state,
  - schedule startup retries,
  - enter or exit the explicit error state.
- A superseded session MUST release timers, pending stream work, and its media
  instance before the next session becomes authoritative.

## Handoff Rules

| Stage | Expected Behavior |
|-------|-------------------|
| Session created | Capture active video id, trigger source, and resume position |
| Native playback blocked | Native video is paused/hidden only for the active session |
| Stream resolved | Stream metadata binds to the active session only |
| Audio ready | Overlay, miniplayer, and below-video controls update to the active video |
| Startup failure | Enter explicit error state and wait for user choice |
| User selects `Try Again` | Create a new active playback session for the same video |
| User selects `Watch Video Instead` | Release audio-mode state and resume native video at current position |

## Invalid States

- Overlay or miniplayer showing data for a video other than the active session’s
  `videoId`
- Duplicate below-video SaveZone button hosts
- Older session callbacks changing loading, playing, retry, or error state after
  a newer session has started
- Audio-mode failure that leaves both blocked native playback and no explicit
  recovery choice

## Required Diagnostics

- Session creation log with `sessionId`, `videoId`, and trigger source
- Session release log with release reason
- Stream request start/finish/abort log with `sessionId`
- Error-state entry log with failure reason
- Recovery-action log for `Try Again` and `Watch Video Instead`
