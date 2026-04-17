<!--
Sync Impact Report
Version change: unversioned-template -> 1.0.0
Modified principles:
- Template Principle 1 -> I. Local-First Audio Handoff
- Template Principle 2 -> II. SPA Navigation State Has a Single Owner
- Template Principle 3 -> III. Audio/Video Handoff Must Fail Safe
- Template Principle 4 -> IV. Regression Proofing Over One-Off Fixes
- Template Principle 5 -> V. Observable, Small-Surface Debugging
Added sections:
- Architecture Boundaries
- Delivery Workflow & Quality Gates
Removed sections:
- None
Templates requiring updates:
- ✅ .specify/templates/plan-template.md
- ✅ .specify/templates/spec-template.md
- ✅ .specify/templates/tasks-template.md
Follow-up TODOs:
- None
-->

# SaveZone Constitution

## Core Principles

### I. Local-First Audio Handoff
SaveZone MUST preserve a local-first architecture. `content.js` coordinates YouTube
watch-page behavior, while `server.py` and the engine scripts own stream extraction,
health, and recovery. No feature may introduce a cloud dependency for playback,
stream preparation, or telemetry required for core use. When the local engine is
unavailable or rejects a request, the extension MUST surface that failure clearly
and keep the user in a recoverable state. Rationale: SaveZone's product promise is
privacy, zero server cost, and resilience through local processing.

### II. SPA Navigation State Has a Single Owner
Every YouTube SPA navigation MUST establish one authoritative generation of state
for `currentVideoId`, `loadingVideoId`, navigation tokens, pending resume time,
retry timers, and any reused media element. Any callback, timeout, mutation
observer, event listener, or async fetch that can outlive a navigation MUST either
verify the active generation before mutating state or be torn down during
navigation cleanup. Rationale: repeated sidebar navigation is the main correctness
risk, and state drift is more dangerous than a single failed fetch.

### III. Audio/Video Handoff Must Fail Safe
Audio mode startup MUST finish as a coherent transition, not as a partial state.
If SaveZone hides or pauses native video, it MUST also either start audio playback
successfully with the overlay/miniplayer in sync or restore a usable fallback with
actionable user messaging. Broad error suppression is prohibited. Any controlled
transition that ignores media errors MUST be narrowly scoped, documented, and
prove that genuine failures still surface to the user. Rationale: the user must
never be trapped between blocked video and broken audio.

### IV. Regression Proofing Over One-Off Fixes
Changes that touch `content.js` playback, navigation, retry behavior, overlays, or
engine contracts MUST add or update verification for all of the following when
applicable: fresh load, full refresh, back/forward navigation, and at least three
consecutive sidebar SPA navigations without a refresh. When browser automation is
not practical, the work MUST define a repeatable manual test sequence and update
the relevant Python or shell-side tests that cover the adjacent contract. Rationale:
SaveZone fails under cumulative lifecycle drift, so fixes that only solve the first
navigation are incomplete.

### V. Observable, Small-Surface Debugging
Lifecycle-affecting code MUST keep state mutation localized and emit grep-friendly
diagnostic logs that include the active video identifier or generation when useful.
Persistent globals, shared `Audio()` reuse, retry loops, and overlay/blocking logic
MUST have an explicit ownership and cleanup story in the plan or code comments
where the lifecycle would otherwise be ambiguous. Rationale: SaveZone's hardest
bugs span DOM timing, media events, and engine responses, so debugging requires
clear state boundaries and inspectable traces.

## Architecture Boundaries

- `content.js` owns YouTube DOM integration, SPA navigation hooks, native-player
  handoff, overlays, and per-tab playback state.
- `background.js` owns extension orchestration, storage-backed defaults, and
  message routing. It MUST NOT become the hidden owner of watch-page lifecycle.
- `server.py`, `run_engine.sh`, and `start_audio_engine.sh` own stream extraction,
  local process lifecycle, and health behavior.
- Contracts exchanged between the extension and the local engine MUST be explicit
  about success, failure, and retry semantics.
- New persistence, caching, or resume behavior MUST document whether it is per-tab,
  per-video, or global across the extension.

## Delivery Workflow & Quality Gates

- Every spec and plan MUST identify the affected lifecycle states, the component
  that owns each state transition, and the fallback behavior when a transition
  fails.
- Every plan MUST pass a Constitution Check covering: local-first architecture,
  navigation generation ownership, fail-safe handoff, repeated-navigation
  verification, and observable diagnostics.
- Every task list for navigation, playback, or engine work MUST include work for
  cleanup/teardown, user-visible failure handling, and verification updates.
- Reviews MUST reject changes that depend on page refresh for recovery, add
  unbounded retries, or mask audio errors without a tightly scoped rationale.
- If a shared persistent `Audio()` element remains in use, the implementation MUST
  document how listeners, source swaps, and stale callbacks are prevented from
  affecting later navigations.

## Governance

This constitution overrides informal workflow preferences for SaveZone. Changes
MUST be reflected in the affected templates and any runtime guidance that depends
on them. Compliance is reviewed in every plan, task list, code review, and release
readiness pass that touches playback, navigation, or engine behavior.

Amendments require: (1) a written update to this constitution, (2) a clear
statement of which principles or sections changed, (3) synchronized template
updates or an explicit justification for why no template change was needed, and
(4) validation that no unresolved placeholder tokens remain.

Versioning policy for this constitution follows semantic versioning: MAJOR for
backward-incompatible governance changes or principle removals, MINOR for new
principles or materially expanded guidance, and PATCH for clarifications that do
not change required behavior.

**Version**: 1.0.0 | **Ratified**: 2026-04-17 | **Last Amended**: 2026-04-17
