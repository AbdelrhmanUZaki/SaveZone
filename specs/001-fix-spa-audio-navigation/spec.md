# Feature Specification: Sidebar Audio Navigation Reliability

**Feature Branch**: `001-fix-spa-audio-navigation`  
**Created**: 2026-04-17  
**Status**: Complete (2026-04-17)  
**Input**: User description: "Stabilize SaveZone's automatic audio-mode transition on YouTube watch pages so repeated sidebar navigation keeps working without requiring a page refresh."

## Clarifications

### Session 2026-04-17

- Q: Which same-tab watch-page transitions are in scope for this feature? → A: Sidebar recommendations plus other same-tab watch-page transitions that reuse the same lifecycle, including autoplay advancing to the next video.
- Q: What should happen when audio-mode startup fails for the active video? → A: Show a clear error state and wait for the user to choose either retrying audio mode or watching normal video.
- Q: If the user chooses normal video after a failed transition, where should playback resume? → A: Resume normal video playback for the active video at the current position reached during the transition attempt.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Seamless Repeated Listening (Priority: P1)

As a listener using SaveZone on YouTube watch pages, I want audio mode to start
correctly every time I move from one recommended video to the next or YouTube
advances to another watch-page video in the same tab, so I can keep listening
without refreshing the page.

**Why this priority**: Repeated sidebar navigation is the core broken journey. If
this remains unreliable, the primary value of SaveZone on watch pages is broken.

**Independent Test**: Enable SaveZone audio mode on one watch page, move through
multiple same-tab watch-page transitions, including sidebar recommendations and
autoplay advances, and confirm that audio mode starts correctly for each new
video without requiring a refresh.

**Acceptance Scenarios**:

1. **Given** SaveZone is already active on a watch page, **When** the user opens a
   different video from the sidebar or YouTube advances to another watch-page
   video in the same tab, **Then** the new video enters audio mode automatically
   and the user can continue listening without refreshing the page.
2. **Given** the user has already changed videos several times in the same tab,
   **When** they open another sidebar recommendation, **Then** SaveZone still
   starts audio mode for the newly selected video instead of remaining stuck in a
   broken or partial transition state.

---

### User Story 2 - Safe Recovery When Transition Fails (Priority: P2)

As a listener, I want a failed audio-mode transition to leave me with a clear and
recoverable experience, so I am never trapped between hidden video playback and
non-working audio playback.

**Why this priority**: Reliability work is incomplete if failure leaves the page
in a dead-end state that only a refresh can fix.

**Independent Test**: Simulate or reproduce a failed transition and confirm the
page stays in one clear error state until the user chooses either retrying audio
mode or returning to normal video playback without a page refresh.

**Acceptance Scenarios**:

1. **Given** SaveZone cannot complete the transition into audio mode for a newly
   selected watch page video, **When** the failure is detected, **Then** the user
   sees a clear recovery message and SaveZone waits for the user to either retry
   audio mode or continue with normal video playback without refreshing the page.
2. **Given** a transition fails after SaveZone has already begun switching away
   from native playback, **When** recovery is offered, **Then** the watch page
   remains in one coherent error state until the user chooses a recovery action,
   instead of leaving audio controls, overlays, and native playback out of sync.
3. **Given** the user chooses to continue with normal video playback after a
   failed transition, **When** SaveZone restores the watch page, **Then** the
   active video resumes from the current position reached during the failed
   transition attempt rather than restarting from the beginning.

---

### User Story 3 - Consistent Watch Page Controls (Priority: P3)

As a listener, I want the watch-page controls for SaveZone to stay aligned with
the active video after navigation, so I can trust the overlay, mini-player, and
watch-page buttons to match the current playback state.

**Why this priority**: Even if playback starts, the experience still feels broken
if page controls stay attached to the wrong state or disappear after navigation.

**Independent Test**: Move through several watch-page videos in the same tab,
including autoplay advances, and confirm that the SaveZone controls remain
visible, accurate, and tied to the currently active video.

**Acceptance Scenarios**:

1. **Given** the user reaches a new watch page video through the sidebar or a
   same-tab autoplay advance, **When** SaveZone completes the transition,
   **Then** the overlay, mini-player, and watch-page buttons all reflect the
   newly active video.
2. **Given** the user retries or recovers from a failed transition, **When** the
   page stabilizes, **Then** duplicate, stale, or mismatched SaveZone controls are
   not left behind from earlier videos in the same tab.

### Edge Cases

- Initial watch-page load works, but repeated sidebar navigation in the same tab
  and other same-tab watch-page transitions that reuse the same lifecycle must
  remain reliable for the same session.
- A full page refresh may reset the page, but the feature must not depend on
  refresh as the normal way to recover from navigation failures.
- The user may navigate quickly between recommended videos before the previous
  transition has fully settled.
- YouTube may advance to another watch-page video automatically in the same tab,
  and the same transition guarantees must still hold.
- A transition may fail after SaveZone has already started replacing native
  playback, and the page must still return to a usable state.
- The watch page may reuse DOM structure between video changes, and SaveZone must
  not display stale controls or stale media state from the previous video.

### Lifecycle & Failure Notes *(mandatory for playback, navigation, or engine work)*

- Each watch-page video change must be treated as a new active playback session
  with a single current owner for transition progress, recovery state, and page
  controls.
- Work that belongs to an older playback session must not be allowed to take over
  a newer session after the user has already moved on to another video.
- If audio mode cannot finish starting for the active video, the user must see one
  clear failure state with one-step actions to retry or continue with normal video,
  and the page must remain in that explicit error state until the user makes a
  choice.
- If the user exits the error state by choosing normal video playback, the active
  video must resume from the current position reached during the failed
  transition attempt.
- Recovery behavior must be consistent whether the failure happens on the first
  watch page load, after a refresh, or after several same-tab sidebar navigations.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST automatically transition supported YouTube watch-page
  videos into SaveZone audio mode when SaveZone is enabled.
- **FR-002**: System MUST treat every same-tab watch-page navigation as a new
  playback session and ensure only the currently active session may complete the
  transition into audio mode.
- **FR-003**: System MUST prevent earlier in-progress work from a previous video
  from overriding, interrupting, or corrupting the currently active video's
  transition.
- **FR-004**: System MUST keep the overlay, mini-player, and watch-page controls
  synchronized with the currently active video after each successful transition.
- **FR-005**: System MUST avoid leaving behind stale, duplicated, or mismatched
  SaveZone controls after repeated navigation in the same tab.
- **FR-006**: System MUST provide a visible recovery path when audio mode cannot
  start for the active video, including a retry option and a way to continue with
  normal video playback without refreshing the page.
- **FR-007**: System MUST restore the watch page to one coherent playback state
  after failure, rather than leaving audio mode partially active.
- **FR-008**: System MUST keep the page in a clear error state after a failed
  transition until the user explicitly chooses either retrying audio mode or
  returning to normal video playback.
- **FR-009**: System MUST resume the active video at the current position reached
  during the failed transition attempt when the user chooses to continue with
  normal video playback.
- **FR-010**: System MUST preserve the expected watch-page experience on initial
  load and full refresh while improving same-tab sidebar navigation reliability.
- **FR-011**: System MUST support repeated sidebar navigation in the same tab
  and other same-tab watch-page transitions that reuse the same lifecycle,
  including autoplay advancing to the next video, without requiring the user to
  reload the page after a small number of video changes.
- **FR-012**: System MUST expose enough observable state and diagnostics during
  testing to determine which playback session is active and why a transition
  succeeded, retried, or failed.

### Key Entities *(include if feature involves data)*

- **Playback Session**: The active watch-page playback attempt for one selected
  video, including its transition progress, ownership, and recovery state.
- **Watch Page Controls**: The SaveZone controls shown on the watch page, such as
  the overlay, mini-player, and below-video actions, which must always match the
  active playback session.
- **Recovery State**: The user-visible failure condition and available actions when
  SaveZone cannot complete the transition into audio mode for the active video.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In manual regression testing, a user can move through at least 10
  consecutive same-tab watch-page transitions, including sidebar-selected videos
  and autoplay advances, with SaveZone enabled and audio mode starts successfully
  for each video without a page refresh.
- **SC-002**: In manual regression testing, the overlay, mini-player, and
  watch-page controls remain aligned with the active video for 100% of successful
  same-tab watch-page transitions in the test sequence.
- **SC-003**: When a transition fails, the page presents a visible recovery path
  within 5 seconds and the user can resume either audio mode or normal video
  playback in a single action without refreshing the page, with normal video
  continuing from the current position reached during the failed transition.
- **SC-004**: Fresh page load and full refresh continue to complete the audio-mode
  transition successfully for the primary watch-page journey after this change.

## Assumptions

- Users have already enabled SaveZone for the current tab or by default before the
  watch-page transition occurs.
- The scope of this feature is limited to YouTube watch-page behavior in the same
  browser tab, including sidebar-driven and autoplay-driven watch-page
  transitions; separate tabs and download workflows are out of scope.
- The current watch-page controls below the video remain part of the intended user
  experience and should continue to appear after successful transitions.
- The local SaveZone engine remains the source of audio playback preparation, and
  this feature focuses on making the watch-page transition reliable rather than
  changing the overall product architecture.
