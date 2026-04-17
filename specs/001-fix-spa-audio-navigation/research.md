# Phase 0 Research: Sidebar Audio Navigation Reliability

## Decision 1: Use a navigation-scoped playback session as the single lifecycle owner

- **Decision**: Represent each same-tab watch-page transition as one
  navigation-scoped `PlaybackSession` that owns the active video id, generation
  token, retry eligibility, teardown, UI synchronization, and recovery state.
- **Rationale**: The current failure pattern appears after several successful
  navigations, which strongly indicates state accumulation rather than a single
  bad fetch. A single owner per transition makes it possible to reject stale work
  consistently and reason about whether a callback still belongs to the active
  video.
- **Alternatives considered**:
  - Keep the current dispersed global state and add more token checks. Rejected
    because stale callbacks, pending timers, and shared media instance behavior
    are already spread across multiple helpers.
  - Push ownership into `background.js`. Rejected because watch-page DOM and media
    lifecycle belong in the content script, and moving ownership outward would
    complicate message timing without solving in-page cleanup.

## Decision 2: Create a fresh `Audio()` instance for each playback session

- **Decision**: Replace the persistent cross-navigation `audioElement` reuse with
  a fresh media instance created for each new `PlaybackSession`, while preserving
  current-position handoff and playback settings during controlled transitions.
- **Rationale**: The current architecture wires long-lived listeners once and then
  reuses the same media instance across source swaps. That makes stale events and
  hidden listener coupling the highest-risk failure source. Session-scoped media
  instances simplify teardown and eliminate cross-session listener contamination.
- **Alternatives considered**:
  - Keep one persistent `Audio()` instance and add stronger generation guards.
    Rejected as the primary fix because listener reuse and source-swap timing are
    the likely root of cumulative failures.
  - Recreate the media instance only after failures. Rejected because it leaves
    the success path exposed to the same accumulating state problem.

## Decision 3: Keep the local engine stream contract stable for this feature

- **Decision**: Leave `GET /stream/{video_id}` response fields and semantics
  unchanged for this feature, and focus implementation on extension-side session
  ownership and recovery behavior.
- **Rationale**: The backend already returns the data required for the current
  watch-page flow: stream URL, title, artist, duration, bitrate, format list, and
  selected format id. The symptom is tied to repeated same-tab navigation rather
  than a changing backend response shape.
- **Alternatives considered**:
  - Add session metadata to the engine response. Rejected because session identity
    is a client-side navigation concern.
  - Add backend retries or sticky stream state. Rejected because it does not solve
    stale DOM/media ownership on the watch page.

## Decision 4: Preserve the explicit error-state recovery model

- **Decision**: On failed startup, keep SaveZone in a visible error state until
  the user explicitly chooses `Try Again` or `Watch Video Instead`; when the user
  chooses normal video, resume the active video at the current position reached
  during the failed attempt.
- **Rationale**: The clarified spec prefers explicit recovery over silent fallback.
  This avoids hidden state changes and keeps the handoff fail-safe.
- **Alternatives considered**:
  - Automatically revert to normal video immediately. Rejected because it hides
    the failure mode and makes debugging harder.
  - Retry automatically before showing the error state. Rejected because the spec
    deliberately chooses explicit user control for startup failure recovery.

## Decision 5: Treat observability and manual regression as first-class outputs

- **Decision**: Add canonical lifecycle logging keyed by active playback session
  and define a manual regression matrix covering fresh load, refresh, repeated
  sidebar hops, autoplay advance, and recovery from a forced startup failure.
- **Rationale**: The hardest bug here is temporal. Clear logs and a repeatable
  regression sequence are required to prove the issue is actually fixed beyond the
  first one or two navigations.
- **Alternatives considered**:
  - Rely only on existing console logs. Rejected because current logs do not make
    session ownership obvious enough to debug stale callbacks.
  - Require automated browser coverage before implementation. Rejected for now
    because the repo currently has Python and script-level tests but no existing
    browser automation harness.
