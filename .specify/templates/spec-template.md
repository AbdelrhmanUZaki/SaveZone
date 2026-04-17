# Feature Specification: [FEATURE NAME]

**Feature Branch**: `[###-feature-name]`  
**Created**: [DATE]  
**Status**: Draft  
**Input**: User description: "$ARGUMENTS"

## User Scenarios & Testing *(mandatory)*

<!--
  IMPORTANT: User stories should be PRIORITIZED as user journeys ordered by importance.
  Each user story/journey must be INDEPENDENTLY TESTABLE - meaning if you implement just ONE of them,
  you should still have a viable MVP (Minimum Viable Product) that delivers value.
  
  Assign priorities (P1, P2, P3, etc.) to each story, where P1 is the most critical.
  Think of each story as a standalone slice of functionality that can be:
  - Developed independently
  - Tested independently
  - Deployed independently
  - Demonstrated to users independently
-->

### User Story 1 - [Brief Title] (Priority: P1)

[Describe this user journey in plain language]

**Why this priority**: [Explain the value and why it has this priority level]

**Independent Test**: [Describe how this can be tested independently - e.g., "Can be fully tested by [specific action] and delivers [specific value]"]

**Acceptance Scenarios**:

1. **Given** [initial state], **When** [action], **Then** [expected outcome]
2. **Given** [initial state], **When** [action], **Then** [expected outcome]

---

### User Story 2 - [Brief Title] (Priority: P2)

[Describe this user journey in plain language]

**Why this priority**: [Explain the value and why it has this priority level]

**Independent Test**: [Describe how this can be tested independently]

**Acceptance Scenarios**:

1. **Given** [initial state], **When** [action], **Then** [expected outcome]

---

### User Story 3 - [Brief Title] (Priority: P3)

[Describe this user journey in plain language]

**Why this priority**: [Explain the value and why it has this priority level]

**Independent Test**: [Describe how this can be tested independently]

**Acceptance Scenarios**:

1. **Given** [initial state], **When** [action], **Then** [expected outcome]

---

[Add more user stories as needed, each with an assigned priority]

### Edge Cases

- What happens on initial watch-page load, on full refresh, and after repeated
  YouTube sidebar SPA navigations?
- How does the feature behave when the local engine is unavailable, slow, or
  returns an unexpected payload?
- What state is preserved or reset when a user toggles between audio mode and
  native video during startup or recovery?
- Which timers, listeners, retries, and pending async operations must be cleaned
  up when the active video changes?

### Lifecycle & Failure Notes *(mandatory for playback, navigation, or engine work)*

- Identify the authoritative owner for each lifecycle state affected by the
  feature (`currentVideoId`, load token/generation, pending resume time,
  overlay/miniplayer state, audio element ownership, engine request state).
- Describe the exact failure path the user will see if startup or reconnection
  does not complete successfully.
- State how stale callbacks, stale fetches, and stale media events are prevented
  from mutating the current navigation.

## Requirements *(mandatory)*

<!--
  ACTION REQUIRED: The content in this section represents placeholders.
  Fill them out with the right functional requirements.
-->

### Functional Requirements

- **FR-001**: System MUST [specific capability]
- **FR-002**: System MUST define which component owns each affected state
  transition.
- **FR-003**: Users MUST be able to recover from failure without refreshing the
  page when the feature touches watch-page playback or navigation.
- **FR-004**: System MUST describe the expected local engine contract or state why
  no engine interaction is involved.
- **FR-005**: System MUST emit or expose enough diagnostics to debug the feature
  during local reproduction.

*Example of marking unclear requirements:*

- **FR-006**: System MUST authenticate users via [NEEDS CLARIFICATION: auth method not specified - email/password, SSO, OAuth?]
- **FR-007**: System MUST retain user data for [NEEDS CLARIFICATION: retention period not specified]

### Key Entities *(include if feature involves data)*

- **[Entity 1]**: [What it represents, key attributes without implementation]
- **[Entity 2]**: [What it represents, relationships to other entities]

## Success Criteria *(mandatory)*

<!--
  ACTION REQUIRED: Define measurable success criteria.
  These must be technology-agnostic and measurable.
-->

### Measurable Outcomes

- **SC-001**: [Primary user outcome stated as an observable success condition]
- **SC-002**: [Recovery or resilience outcome, especially for failure paths]
- **SC-003**: [Repeatability outcome, e.g. behavior remains correct across
  repeated SPA navigations when relevant]
- **SC-004**: [Operational/debuggability outcome if lifecycle or engine work is
  involved]

## Assumptions

<!--
  ACTION REQUIRED: The content in this section represents placeholders.
  Fill them out with the right assumptions based on reasonable defaults
  chosen when the feature description did not specify certain details.
-->

- [Assumption about target users, e.g., "Users have stable internet connectivity"]
- [Assumption about scope boundaries, e.g., "Mobile support is out of scope for v1"]
- [Assumption about data/environment, e.g., "Existing authentication system will be reused"]
- [Dependency on existing system/service, e.g., "Requires access to the existing user profile API"]
