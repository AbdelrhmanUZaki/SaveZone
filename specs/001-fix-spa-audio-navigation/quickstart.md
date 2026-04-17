# Quickstart: Sidebar Audio Navigation Reliability

## Goal

Verify that SaveZone keeps entering audio mode reliably across repeated same-tab
watch-page transitions and recovers cleanly from startup failure without a page
refresh.

## Prerequisites

1. Start the local engine from the repository root:
   - `./start_audio_engine.sh`
2. Load the extension as unpacked in a Chromium-based browser.
3. Open a YouTube watch page and enable SaveZone for the tab.
4. Open DevTools on the watch page so lifecycle diagnostics are visible.

## Validation Flow

### Scenario 1: Initial Load

1. Open a watch page with SaveZone enabled.
2. Confirm native video is replaced by the SaveZone audio experience.
3. Confirm the below-video SaveZone controls appear once.

Expected result:
- Audio playback begins normally.
- Overlay and miniplayer reflect the active video.

### Scenario 2: Full Refresh

1. Refresh the watch page.
2. Wait for SaveZone to re-enter audio mode.

Expected result:
- Audio mode still starts successfully after refresh.
- No duplicate controls appear.

### Scenario 3: Repeated Same-Tab Transitions

1. Start from a working watch page.
2. Open 10 consecutive new watch-page videos in the same tab using a mix of:
   - sidebar recommendation clicks,
   - autoplay advance where available.

Expected result:
- Every transition enters audio mode successfully.
- No page refresh is required.
- Overlay, miniplayer, and below-video controls always match the active video.

### Scenario 4: Recovery From Startup Failure

1. Force or simulate a startup failure for the active video.
2. Wait for the explicit SaveZone error state.
3. Choose `Watch Video Instead`.
4. Repeat the failure and choose `Try Again`.

Practical ways to force startup failure (pick one):

- Stop the local engine process (so `http://127.0.0.1:8000` is unreachable), then
  trigger a same-tab transition.
- In Chrome DevTools: Network -> Request blocking, add a pattern like
  `*127.0.0.1:8000/stream/*` (or `*localhost:8000/stream/*`), then trigger a
  same-tab transition.
- In Chrome DevTools: Network -> set throttling to `Offline` temporarily, then
  trigger a same-tab transition.

Expected result:
- The error state becomes visible within 5 seconds.
- `Watch Video Instead` resumes native playback for the active video at the
  current position reached during the failed attempt.
- `Try Again` creates a fresh attempt without requiring a page refresh.

### Scenario 5: Back/Forward Sanity Check

1. Navigate between two previously visited in-scope watch pages using browser
   back and forward controls.

Expected result:
- If the resulting page is a new watch-page video, SaveZone treats it like a new
  playback session and keeps controls in sync.

## Regression Notes

- Record the transition order used in Scenario 3 if a failure occurs.
- Capture session-scoped lifecycle logs when a stale callback or mismatched UI
  state appears.
- If Scenario 3 passes but Scenario 4 fails, treat recovery-state handling as the
  remaining blocker.

## Implementation Notes (2026-04-17)

### What Was Fixed

The sidebar audio navigation bug was caused by race conditions in session management:

1. **Multiple navigation events**: YouTube fires multiple `yt-navigate-finish` events during SPA navigation, causing multiple sessions to be created rapidly.

2. **Session invalidation race**: `loadingVideoId` was being cleared too early, causing `isCurrentNavigation()` to return incorrect values.

3. **processCurrentVideo double-call**: Multiple stream fetches could start for the same video because `streamState` wasn't checked before initiating new fetches.

4. **Global requestController**: A single global `requestController` was being overwritten when multiple sessions were created, causing abort logic to fail.

5. **isAdShowing() false positive**: The ad detection was returning TRUE in Brave (which blocks ads), causing sessions to incorrectly schedule retries.

### Key Fixes Applied to content.js

- `invalidateNavigationRequest()` no longer clears `loadingVideoId` - only marks navigation as invalid
- `processCurrentVideo()` only calls `invalidateNavigationRequest()` when `forceReload=false`
- Added session ID capture (`initialSessionId`) for validity checks throughout async operations
- Added `activeSession.requestController` for per-session abort control
- Added `streamState` check to prevent duplicate stream fetches
- Fixed `isAdShowing()` to check specific selectors and verify element visibility
- Fixed multiple undefined variable references (`activeSessionId`, `token`)

### Code Cleanup (2026-04-17)

- Removed duplicate `abortActiveStreamRequest()` definition (old version at line 289)
- Removed redundant `abortActiveStreamRequest()` call in `invalidateNavigationRequest()`
- Removed unreachable `else` block in `initAudioPlayer` (always creates new Audio)

### Validation Results

- Scenario 1 (Initial Load): PASS
- Scenario 2 (Full Refresh): PASS
- Scenario 3 (Repeated Same-Tab Transitions): PASS - 10 consecutive sidebar navigations all entered audio mode successfully
- Scenario 4 (Recovery From Startup Failure): NOT TESTED
- Scenario 5 (Back/Forward Sanity Check): NOT TESTED
