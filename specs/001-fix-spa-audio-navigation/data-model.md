# Data Model: Sidebar Audio Navigation Reliability

## Entity: PlaybackSession

**Purpose**: Represents one active same-tab watch-page transition that may enter
audio mode, fail, recover, or be superseded by a newer transition.

## Mapping To Existing Runtime State (Current Code Anchors)

This feature is expected to replace or subsume parts of the existing global state
in `content.js` with a session owner.

- Transition detection: `content.js:752` / `content.js:760`
- Token + loading identity: `content.js:171` (`navigationRequestToken`,
  `loadingVideoId`)
- Startup pipeline: `content.js:2635` (calculates resume time, blocks native,
  fetches stream, initializes player)
- Error UI + recovery action: `content.js:1206` and `content.js:1356`
- Native resume position: `content.js:1427` (`removeAggressiveBlock(resumeTime)`)

### Fields

| Field | Type | Description | Validation |
|-------|------|-------------|------------|
| `sessionId` | string | Unique identifier for the active playback session | MUST be unique per same-tab transition |
| `videoId` | string | Active YouTube watch-page video id | MUST match the current watch page video |
| `trigger` | enum | Source of the transition | MUST be one of `initial-load`, `refresh`, `sidebar`, `autoplay`, `history`, `manual-retry` |
| `status` | enum | Current lifecycle phase | MUST be one of `detecting`, `loading-stream`, `loading-audio`, `ready`, `playing`, `error`, `released` |
| `requestedAt` | number | Session creation timestamp | MUST be present |
| `resumeTime` | number | Position to resume audio or native video from | MUST be `>= 0` |
| `streamRequestState` | enum | State of stream acquisition | MUST be one of `idle`, `in-flight`, `resolved`, `aborted`, `failed` |
| `reconnectAttempts` | number | Number of mid-stream reconnect attempts made by this session | MUST be `>= 0` |
| `startupError` | RecoveryState or null | Current startup failure state | Present only when startup fails |
| `uiState` | WatchPageControlsState | Overlay, miniplayer, and below-video control sync state | MUST reflect the active session only |

### State Transitions

```text
detecting -> loading-stream -> loading-audio -> ready -> playing
loading-stream -> error
loading-audio -> error
playing -> error
error -> loading-stream        (retry audio mode)
error -> released              (return to normal video)
any active state -> released   (superseded by newer session)
```

### Relationships

- Owns exactly one session-scoped media instance while active.
- Owns zero or one active `RecoveryState`.
- Owns one `WatchPageControlsState`.

## Entity: RecoveryState

**Purpose**: Captures the explicit error state shown when audio-mode startup or
continued playback cannot complete for the active session.

### Fields

| Field | Type | Description | Validation |
|-------|------|-------------|------------|
| `reason` | enum | Failure category shown to the user | MUST be one of `engine-unavailable`, `engine-error`, `invalid-response`, `audio-load-failed`, `playback-interrupted` |
| `title` | string | User-facing summary | MUST be non-empty |
| `message` | string | User-facing explanation | MUST be non-empty |
| `hint` | string | User-facing next-step guidance | MUST be non-empty |
| `enteredAt` | number | Time error state became active | MUST be present |
| `resumeTime` | number | Position to resume normal video from if chosen | MUST be `>= 0` |

### Behavior Rules

- Exists only for the currently active `PlaybackSession`.
- Persists until the user chooses retry or normal video playback.
- Returning to normal video uses `resumeTime` from the failed session.

## Entity: WatchPageControlsState

**Purpose**: Describes whether SaveZone’s visible watch-page controls match the
currently active playback session.

### Fields

| Field | Type | Description | Validation |
|-------|------|-------------|------------|
| `overlayVisible` | boolean | Whether the audio overlay is currently shown | MUST match active session status |
| `miniPlayerVisible` | boolean | Whether the miniplayer is visible | MUST match active session status |
| `nativeButtonsVisible` | boolean | Whether below-video controls are mounted | MUST remain available on in-scope watch pages |
| `boundVideoId` | string | Video id currently represented by the controls | MUST equal active session `videoId` |
| `errorVisible` | boolean | Whether the explicit error state is shown | MUST be true only while the active session is in `error` |

### Invariants

- Controls MUST never reference an older session once a newer session becomes
  active.
- Error overlay and normal audio overlay MUST not be visible at the same time.
- Duplicate control hosts are invalid and must be removed during session setup.

## Entity: StreamSelection

**Purpose**: Captures the chosen audio stream metadata received from the local
engine for one playback session.

### Fields

| Field | Type | Description | Validation |
|-------|------|-------------|------------|
| `url` | string | Direct media URL for playback | MUST be non-empty on success |
| `title` | string | Display title | SHOULD default to YouTube title |
| `artist` | string | Display artist/uploader | SHOULD default to uploader or `YouTube` |
| `duration` | number | Media duration in seconds | MUST be `>= 0` |
| `bitrate` | number | Selected audio bitrate | MUST be `> 0` on successful playback |
| `currentFormatId` | string | Selected audio format id | MAY be null only when backend falls back |

### Relationships

- Belongs to exactly one `PlaybackSession`.
- Is replaced, not mutated across different sessions.
