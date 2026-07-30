<p align="center">
  <img src="icons/icon128.svg" width="128" height="128" alt="SaveZone Logo">
</p>

# SaveZone

SaveZone is a Chrome (Chromium) extension that:
- Plays YouTube as **audio-only** (less bandwidth + less CPU/GPU)
- Downloads audio/video using a **local engine** (no paid servers)

Key features:
- In-page controls on YouTube (quick toggle + download button)
- Global default mode (Audio ON/OFF) with per-tab override
- Audio player overlay (play/pause, seek, speed, volume)
- Download manager (audio-only or video; basic + advanced format selection)
- Merge video + audio formats into a single file when needed (FFmpeg via local engine)
- Focus Mode options (hide comments/sidebar/shorts/end screens)

The local engine runs on `http://127.0.0.1:18743`.

> Inspired by [youtube-audio-mode](https://github.com/devahmedadli/youtube-audio-mode) by [Ahmed Nasser](https://github.com/devahmedadli).

---

## Requirements

- Chromium browser (Chrome / Edge / Brave / Arc)
- Python **3.9+**
- Optional but recommended: `uv` (package manager)
- Network access on first setup (to install dependencies via `uv sync`, or bootstrap `uv`)

---

## Install

### 1) Load the extension

1. Open `chrome://extensions`
2. Enable Developer mode
3. Click “Load unpacked”
4. Select this project folder

### 2) Start the engine

Quick start (with health monitoring / auto-restart):
- Mac/Linux: `./run_engine.sh`
- Windows PowerShell: `.\run_engine.ps1`

One-shot foreground (for debugging):
- Mac/Linux: `./start_audio_engine.sh` or `./run_engine.sh --foreground`

Install as a persistent service:
- Mac/Linux: `./start_audio_engine.sh --install`
- Uninstall: `./start_audio_engine.sh --uninstall`
- Preflight checks: `./start_audio_engine.sh --doctor`

Windows:
- Temporary: double-click `start_audio_engine.bat`
- Persistent/uninstall: `start_audio_engine.bat --install` / `start_audio_engine.bat --uninstall`

Linux service notes:
- Uses `systemd --user` when available.
- Otherwise falls back to user autostart (cron `@reboot` or XDG desktop autostart).

Offline/locked-down machines:
- Build the venv once on a machine with network: `uv sync --no-dev`
- Copy the project (including `.venv`) to the target machine
- Start without syncing:
  - Mac/Linux: `./start_audio_engine.sh --no-sync`
  - Windows: `start_audio_engine.bat --no-sync`

---

## Use

- Open a YouTube video
- Use the extension UI / in-page controls to enable audio-only mode
- `Global Extension Enable` sets the default mode for newly opened tabs
- The main popup toggle and in-page toggle are per-tab controls and can override global mode for that tab only
- Changing global mode does not force-change currently open tabs
- If global mode is ON, per-tab toggle is ON by default (unless that tab has a manual override)
- Example: set global ON, then turn one tab OFF to watch video normally in that tab only
- Example: set global OFF, then turn one tab ON to enable audio mode only in that tab
- Use the download UI to fetch audio/video formats

---

## Troubleshooting

- “Engine offline” in the extension: start the engine (`./start_audio_engine.sh`) or install it (`./start_audio_engine.sh --install`).
- Port `18743` already in use: stop the existing engine (`./start_audio_engine.sh --uninstall` or `start_audio_engine.bat --uninstall`) or free the port.
- `uv` not found:
  - Install `uv` yourself, or
  - Bootstrap it:
    - Mac/Linux: `./start_audio_engine.sh --bootstrap-uv` (requires `curl` + network)
    - Windows: `start_audio_engine.bat --bootstrap-uv` (requires PowerShell + network)
- Downloads not starting: confirm the engine is running and check `engine.log` (firewall/antivirus can block localhost on some systems).

Logs:
- Engine output: `engine.log`
- Restart monitor: `restart.log`

---

## Architecture (high-level)

- Chrome MV3 extension (UI + content scripts)
- Local FastAPI/uvicorn server for extraction/download work (`yt-dlp`, FFmpeg via `imageio-ffmpeg`)

---

## Development

- Run tests: `uv run pytest`

---

## License

See [LICENSE](LICENSE) for details.
