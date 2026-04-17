# Contract: Local Stream Endpoint

## Endpoint

- **Method**: `GET`
- **Path**: `/stream/{video_id}`
- **Purpose**: Return the audio stream metadata required for one watch-page
  playback session.

## Current Implementation Anchor

- Engine handler: `server.py:694` (`GET /stream/{video_id}`)
- Client callsite: `content.js:1498` (`fetchStreamUrl`)

## Request Inputs

| Input | Location | Required | Notes |
|-------|----------|----------|-------|
| `video_id` | Path | Yes | Must be an 11-character YouTube video id |
| `format_id` | Query | No | Optional preferred audio format |
| `X-SaveZone-Auth` | Header | Yes | Local auth token required by the engine |

## Success Response

```json
{
  "url": "https://...",
  "title": "Video title",
  "artist": "Uploader",
  "duration": 123,
  "bitrate": 160,
  "formats": [
    {
      "format_id": "251",
      "ext": "webm",
      "abr": 160,
      "url": "https://..."
    }
  ],
  "current_format_id": "251"
}
```

## Response Guarantees

- `url` is present for successful startup.
- `title`, `artist`, `duration`, and `bitrate` are available for UI sync and
  playback diagnostics.
- `formats` and `current_format_id` remain available for future format-aware UI
  behavior.
- This feature does not require schema changes to the endpoint.

## Failure Semantics

| Condition | Expected Response |
|-----------|-------------------|
| Missing or invalid auth token | `401 Unauthorized` |
| Invalid video id format | `400 Bad Request` |
| Extraction or backend failure | `400` or `5xx` with error detail |
| Slow or unreachable engine | Client-side timeout or network failure |

## Client Expectations For This Feature

- The content script treats the stream response as session-scoped input and MUST
  discard it if a newer playback session is already active.
- The client MUST not depend on the engine to understand YouTube SPA lifecycle or
  browser-tab session ownership.
- Startup failure based on this endpoint transitions the active session into the
  explicit user-facing error state defined in the spec.
