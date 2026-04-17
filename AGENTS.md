# SaveZone Development Guidelines

Auto-generated from all feature plans. Last updated: 2026-04-17

## Active Technologies

- JavaScript for Chrome MV3 extension runtime; Python >=3.9 for local engine + Chrome Extension APIs, FastAPI, uvicorn, yt-dlp, imageio-ffmpeg (001-fix-spa-audio-navigation)

## Project Structure

```text
backend/
frontend/
tests/
```

## Commands

uv run pytest

## Code Style

JavaScript for Chrome MV3 extension runtime; Python >=3.9 for local engine: Follow standard conventions

## Recent Changes

- 001-fix-spa-audio-navigation: Complete - Fixed race conditions in session management for reliable audio mode across repeated same-tab YouTube watch-page transitions

<!-- MANUAL ADDITIONS START -->
<!-- MANUAL ADDITIONS END -->
