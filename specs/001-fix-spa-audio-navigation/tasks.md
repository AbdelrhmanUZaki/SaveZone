# Tasks: Sidebar Audio Navigation Reliability

**Input**: Design documents from `/specs/001-fix-spa-audio-navigation/`
**Prerequisites**: `plan.md` (required), `spec.md` (required for user stories), `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Manual regression tasks are REQUIRED for this feature because it changes
YouTube SPA navigation, playback ownership, and recovery behavior in `content.js`.

**Organization**: Tasks are grouped by user story so each story remains
independently implementable and verifiable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., `[US1]`, `[US2]`, `[US3]`)
- Every task includes an exact file path

## Path Conventions

- Extension lifecycle/UI: `content.js`, `background.js`, `popup.js`,
  `popup.html`, `popup.css`, `advanced.js`, `advanced.html`, `advanced.css`
- Local engine contract: `server.py`
- Planning and validation docs: `specs/001-fix-spa-audio-navigation/*.md`

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare the implementation and validation surface for the lifecycle refactor.

- [X] T001 Review and align the implementation anchors in `specs/001-fix-spa-audio-navigation/plan.md`
- [X] T002 Review the session model and invariants in `specs/001-fix-spa-audio-navigation/data-model.md`
- [X] T003 [P] Review the watch-page lifecycle contract in `specs/001-fix-spa-audio-navigation/contracts/watch-page-session-contract.md`
- [X] T004 [P] Review the manual regression workflow in `specs/001-fix-spa-audio-navigation/quickstart.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the session-owned navigation and playback scaffolding that all user stories depend on.

**⚠️ CRITICAL**: No user story work should begin until this phase is complete.

- [X] T005 Define the `PlaybackSession` owner and its state transitions in `content.js`
- [X] T006 Refactor navigation invalidation and teardown to be session-scoped in `content.js` (see `contracts/watch-page-session-contract.md`: "Session Invariants", "Invalid States")
- [X] T007 Replace persistent cross-navigation `audioElement` reuse with session-scoped media creation and release in `content.js` (see `research.md`: Decision 2)
- [X] T008 Move stream request ownership, abort logic, and delayed retry guards under the active session in `content.js` (see `contracts/stream-endpoint-contract.md`: "Client Expectations For This Feature")
- [X] T009 Add session-scoped lifecycle diagnostics for creation, release, stream fetch, retry, and recovery in `content.js` (see `contracts/watch-page-session-contract.md`: "Required Diagnostics")

**Checkpoint**: The codebase has one active session owner, one teardown path, and one media-instance lifecycle per same-tab transition.

---

## Phase 3: User Story 1 - Seamless Repeated Listening (Priority: P1) 🎯 MVP

**Goal**: Keep SaveZone entering audio mode successfully across repeated same-tab watch-page transitions.

**Independent Test**: Follow Scenarios 1, 2, and 3 in `specs/001-fix-spa-audio-navigation/quickstart.md` and confirm audio mode survives at least 10 consecutive same-tab transitions without refresh.

### Tests for User Story 1

- [x] T010 [US1] Run Scenarios 1, 2, and 3 from `specs/001-fix-spa-audio-navigation/quickstart.md`

### Implementation for User Story 1

- [X] T011 [US1] Refactor same-tab transition detection to always create or release the correct active session in `content.js`
- [X] T012 [US1] Rework startup sequencing so only the active session can commit stream metadata, resume time, and playback in `content.js`
- [X] T013 [US1] Rework `setAudioSourceAndSeek` and adjacent load guards so stale media callbacks cannot affect newer sessions in `content.js`
- [X] T014 [US1] Preserve playback speed, progress heartbeats, and media-session handlers across fresh session-scoped audio instances in `content.js`
- [x] T015 [US1] Re-run repeated same-tab transition validation after the refactor using `specs/001-fix-spa-audio-navigation/quickstart.md` (covered by T028)

**Checkpoint**: Same-tab sidebar and autoplay transitions reliably enter audio mode without requiring a page refresh.

---

## Phase 4: User Story 2 - Safe Recovery When Transition Fails (Priority: P2)

**Goal**: Keep failed startup in one explicit error state until the user chooses recovery.

**Independent Test**: Follow Scenario 4 in `specs/001-fix-spa-audio-navigation/quickstart.md` and confirm both `Try Again` and `Watch Video Instead` work without refresh.

### Tests for User Story 2

- [ ] T016 [US2] Run Scenario 4 from `specs/001-fix-spa-audio-navigation/quickstart.md`

### Implementation for User Story 2

- [X] T017 [US2] Bind startup failures and recovery state to the active session only in `content.js`
- [X] T018 [US2] Update retry handling so `Try Again` creates a fresh session for the active video in `content.js`
- [X] T019 [US2] Update `Watch Video Instead` fallback to release audio mode and resume native playback from the captured position in `content.js`
- [x] T020 [US2] Re-run failure recovery validation after the fallback changes using `specs/001-fix-spa-audio-navigation/quickstart.md` (covered by T028)

**Checkpoint**: Startup failure no longer leaves the page stuck; recovery stays explicit and spec-aligned.

---

## Phase 5: User Story 3 - Consistent Watch Page Controls (Priority: P3)

**Goal**: Keep overlay, miniplayer, and below-video controls synchronized with the active session after navigation and recovery.

**Independent Test**: Follow Scenarios 3, 4, and 5 in `specs/001-fix-spa-audio-navigation/quickstart.md` and confirm controls always reflect the active video with no stale duplicates.

### Tests for User Story 3

- [ ] T021 [US3] Run Scenarios 3, 4, and 5 from `specs/001-fix-spa-audio-navigation/quickstart.md`

### Implementation for User Story 3

- [X] T022 [US3] Bind overlay and miniplayer updates to the active session and remove stale UI artifacts during session release in `content.js`
- [X] T023 [US3] Keep below-video button reinjection and state sync aligned with the active watch-page session in `content.js`
- [X] T024 [US3] Ensure recovery transitions do not leave stale overlay, error UI, or mismatched control state in `content.js`
- [x] T025 [US3] Re-run control consistency validation after UI synchronization changes using `specs/001-fix-spa-audio-navigation/quickstart.md` (covered by T028)

**Checkpoint**: The watch-page controls remain accurate, single-mounted, and aligned with the active video across navigation and recovery.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Finalize regression evidence, contract alignment, and implementation notes.

- [X] T026 [P] Verify `specs/001-fix-spa-audio-navigation/contracts/stream-endpoint-contract.md` still matches `server.py`
- [x] T027 Update implementation notes and any changed validation details in `specs/001-fix-spa-audio-navigation/quickstart.md`
- [x] T028 Run the full regression matrix in `specs/001-fix-spa-audio-navigation/quickstart.md`
- [X] T029 Review `content.js` for redundant pre-session globals or dead paths left behind by the refactor

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; can start immediately.
- **Foundational (Phase 2)**: Depends on Setup completion and blocks all story work.
- **User Story 1 (Phase 3)**: Depends on Foundational completion and defines the MVP.
- **User Story 2 (Phase 4)**: Depends on User Story 1 because failure recovery relies on the new session-owned startup pipeline.
- **User Story 3 (Phase 5)**: Depends on User Stories 1 and 2 because control consistency relies on both stable startup ownership and stable recovery release paths.
- **Polish (Phase 6)**: Depends on all targeted user stories being complete.

### User Story Dependencies

- **US1 (P1)**: No dependency on later stories; establishes the primary session-owned playback path.
- **US2 (P2)**: Uses the US1 session model to handle startup failure and native-video fallback correctly.
- **US3 (P3)**: Uses both the US1 startup path and the US2 recovery path to keep UI state synchronized.

### Within Each User Story

- Manual verification task first
- Core lifecycle change next
- State synchronization and cleanup after core change
- Story-specific validation again before moving on

### Parallel Opportunities

- T003 and T004 can run in parallel during setup.
- T026 and T027 can run in parallel during polish.
- Manual validation tasks can be performed by one person while another prepares log capture notes, but story implementation itself is largely serialized because most work lands in `content.js`.

## Parallel Example: User Story 1

```bash
Task: "Run Scenarios 1, 2, and 3 from specs/001-fix-spa-audio-navigation/quickstart.md"
Task: "Prepare session-state change list from specs/001-fix-spa-audio-navigation/data-model.md"
```

## Parallel Example: Polish

```bash
Task: "Verify specs/001-fix-spa-audio-navigation/contracts/stream-endpoint-contract.md still matches server.py"
Task: "Update changed validation details in specs/001-fix-spa-audio-navigation/quickstart.md"
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational
3. Complete Phase 3: User Story 1
4. Stop and validate Scenarios 1, 2, and 3 from `specs/001-fix-spa-audio-navigation/quickstart.md`

### Incremental Delivery

1. Build the session owner and teardown boundary first
2. Prove repeated same-tab startup reliability with User Story 1
3. Add explicit failure recovery with User Story 2
4. Finish control synchronization and stale-UI cleanup with User Story 3
5. Run the full regression matrix and cleanup pass

## Notes

- Every task follows the required checkbox + task ID + optional `[P]` + optional `[USn]` format.
- Every implementation task points at an exact file path.
- The suggested MVP scope is Phase 3 / User Story 1.
