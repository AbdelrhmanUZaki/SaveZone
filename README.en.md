<p align="center">
  <img src="src/extension/icons/icon128.svg" width="128" height="128" alt="SaveZone Logo">
</p>

# SaveZone

- Plays YouTube as **audio only** — less bandwidth, less CPU and GPU
- Downloads audio, video or a whole playlist through a **local engine** running on your own machine
- Everything is local: no account, no project servers, no tracking

> 🇪🇬 **بالعربية؟** اقرأ [نسخة README بالعربية](README.md) ←

## Screenshots

<p align="center">
  <img src="docs/screenshots/audio-mode.png" alt="Audio mode on a YouTube video with the floating player and the popup" width="800">
</p>

<p align="center">
  <img src="docs/screenshots/download-formats.png" alt="The format table in the download panel" width="800">
</p>

## Quick start (Linux and macOS)

Run these commands from the repository root (the folder that contains `README.md`):

1. Install the dependencies once: `uv sync`
2. Start the engine: `./launchers/linux/run_engine.sh`
3. Build the extension: `python -B tools/build_extension.py`
4. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose the `dist/extension` folder.

Confirm the engine is up by opening `http://127.0.0.1:18743/ping` in your browser.

> On Windows? Jump to the [Windows section](#windows-optional) at the end of Install.

## Features

- In-page controls on YouTube (quick toggle + download button)
- Global default mode (Audio ON/OFF) with per-tab override
- Audio player overlay (play/pause, seek, speed, volume)
- Download manager (audio-only or video; basic + advanced format table with search and filters)
- **Full-playlist downloads** — one click downloads every video in order into a numbered folder named after the playlist; the batch lives in the engine, so closing the browser doesn't stop it
- Merge video + audio formats into a single file when needed (FFmpeg via local engine)
- Focus Mode options (hide comments/sidebar/shorts/end screens)

> ⚖️ SaveZone is not affiliated with Google or YouTube. Downloading may violate YouTube's Terms of Service, so only download content you have the right to. Downloads use [yt-dlp](https://github.com/yt-dlp/yt-dlp) (public domain, Unlicense), which you install yourself.

The local engine runs on `http://127.0.0.1:18743`.

> Inspired by [youtube-audio-mode](https://github.com/devahmedadli/youtube-audio-mode) by [Ahmed Nasser](https://github.com/devahmedadli).

---

## Requirements

- A Chromium browser at version **116 or newer** (the manifest's minimum; the `offscreen` API arrived in 109).
- **Platforms:** Linux and macOS are the primary target. Tested on Linux daily, and partially on Windows 11. macOS uses the same shell scripts and a launchd service, but it has not been run on a Mac yet — treat it as experimental.
- Python **3.10+**.
- `uv` (package manager) — strongly recommended on Linux/macOS. Not needed on Windows.
- Network access on first setup, to install dependencies.

> Dependency versions are pinned in `uv.lock` — `uv sync` installs the exact known-good set (verified with `yt-dlp 2026.10.26` on 2026-11-05).

---

## Install

### Linux and macOS

#### 1) Load the extension

1. Run `python -B tools/build_extension.py` to create the `dist/extension` folder.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and choose `dist/extension`.

#### 2) Start the engine

Quick start, with health monitoring and automatic restart:

```bash
./launchers/linux/run_engine.sh
```

One-shot in the foreground (for testing):

```bash
./launchers/linux/start_audio_engine.sh
# or
./launchers/linux/run_engine.sh --foreground
```

Install as a persistent background service:

```bash
./launchers/linux/start_audio_engine.sh --install
./launchers/linux/start_audio_engine.sh --uninstall
./launchers/linux/start_audio_engine.sh --doctor   # full requirements check
```

#### 3) Let the popup start the engine

Register the native host once:

```bash
./launchers/linux/start_audio_engine.sh --install-host
```

Remove it with `--uninstall-host`. Without it, start the engine by hand with the command above.

#### Offline machines

```bash
uv sync --no-dev          # once, on a machine with network
# copy the whole project, including .venv, to the other machine
./launchers/linux/start_audio_engine.sh --no-sync
```

### Windows (optional)

1. Run `launchers\windows\SETUP_Windows.cmd` once to prepare the environment and dependencies.
2. Run `python -B tools/build_extension.py`, open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `dist/extension`.
3. For daily use: `launchers\windows\START_SaveZone.cmd`.
4. To stop: `launchers\windows\STOP_SaveZone.cmd`. For diagnostics: `launchers\windows\START_Visible_Debug.cmd`.

`SETUP_Windows.cmd` registers the native host automatically, so the popup's Start button works. Windows release history is in [WINDOWS_CHANGES.md](docs/WINDOWS_CHANGES.md).

---

## Use

- Open a YouTube video.
- Use the extension UI or the in-page controls to enable audio-only mode.
- `Global Extension Enable` sets the default mode for newly opened tabs.
- The main popup toggle and the in-page toggle are per-tab controls and can override global mode for that tab only.
- Changing global mode does not force-change currently open tabs.
- Example: set global ON, then turn one tab OFF to watch video normally in that tab only.
- Example: set global OFF, then turn one tab ON to enable audio mode only in that tab.
- Use the download UI to fetch audio/video formats.
- Videos inside a playlist show a **"Download full playlist"** button — the kind (audio/video) follows the sub-tab you're on, videos download in order into their own folder, and closing the popup doesn't stop the batch.
- Shortcuts: `Alt+Shift+P` plays or pauses SaveZone audio, `Alt+Shift+M` turns SaveZone on or off for the current tab, and `Alt+Shift+S` opens its settings. Change them on `chrome://extensions/shortcuts`.
- **Auto-detect on other sites:** open the popup on a page that is not YouTube, tick **Detect downloads on this site**, and accept Chrome's permission for that one site. It is off by default and works one site at a time; the detector reads the page URL and its media URLs, and shows a **Download with SaveZone** button when it finds one. Untick the box to stop it.

---

## Signed-in downloads (the session cookie file)

YouTube refuses some downloads on a connection it does not recognise ("Sign in to confirm you're not a bot"). SaveZone's answer is your own browser session, without exporting anything by hand:

1. Open the popup, go to Settings, and press **Use my browser session**. The extension asks Chrome for this browser's cookies for the site, and the engine writes them to a cookie file.
2. The popup tells you how many cookies it saved, and whether they look like a signed-in session.
3. Press **Stop** next to it (or delete the file) to clear them. SaveZone keeps them until you do.

Where the file lives:
- Linux: `~/.local/state/savezone/session_cookies.txt`
- Windows: `%LOCALAPPDATA%\SaveZone\session_cookies.txt`

It is plaintext and created with `0600` permissions, and it is read only by yt-dlp, which sends those cookies to the site they belong to. That is what makes the download work, and it is why the file deserves the same care as being signed in. `PRIVACY.md` spells this out in full.

Pasted links to other sites use the same feature. The first time you fetch a link from a site other than YouTube, Chrome asks whether SaveZone may read cookies on that one site. Say yes and private or logged-in media on that site works too. Say no and that link is still resolved and downloaded, but with no cookie file at all: the saved session is not used for it, even if the file already holds cookies for that site, and nothing the download receives is written back. The popup names the site the saved session belongs to, so a session saved for one site is never reported as a sign-in somewhere else. SaveZone never asks for access to all sites.

---

## Privacy and permissions

Everything runs on your machine. No account, no analytics, no tracking, and nothing is sent to the developer.

What the extension asks for, and why:

- `activeTab` and `scripting`: to control the YouTube page you have open, and only when you press the extension button.
- `tabs`: to know which tab is playing audio so pause and resume hit the right one.
- `storage`: to keep your settings locally in the browser (mode, language, quality, focus mode, listening history).
- `offscreen`: to keep audio playing in the background after you leave the page.
- `nativeMessaging`: to start the local engine on your machine.
- Access to `youtube.com` and `googlevideo.com`: to read the video and audio data from the source.
- Access to `127.0.0.1:18743`: the local engine running on your own computer.

The only traffic that leaves your machine is the YouTube requests themselves and the links you paste in to download. Nothing goes to a project server, because there is no project server.

Where things are stored:
- Linux: engine logs in `~/.local/state/savezone`, engine settings in `~/.config/savezone`.
- Windows: engine logs in `%LOCALAPPDATA%\SaveZone`, engine settings in `%APPDATA%\SaveZone`.

Your settings live in the browser's local storage, and downloaded files go to the folder you choose (Downloads by default).

Full policy: [PRIVACY.md](PRIVACY.md).

## Troubleshooting

- “Engine offline” in the extension: the Start button needs the native host. On Linux/macOS register it once with `./launchers/linux/start_audio_engine.sh --install-host`, or start the engine by hand with `./launchers/linux/run_engine.sh` (or install it as a service with `--install`). On Windows: `launchers\windows\START_SaveZone.cmd` after running `SETUP_Windows.cmd` once.
- Port `18743` already in use: stop the existing engine (`./launchers/linux/start_audio_engine.sh --uninstall` or `launchers\windows\STOP_SaveZone.cmd`) or free the port.
- `uv` not found: install it yourself, or let the script bootstrap it with `./launchers/linux/start_audio_engine.sh --bootstrap-uv` (requires `curl` and network).
- Downloads fail with `HTTP 403`, stop mid-way, or quality drops to 360p: YouTube periodically tightens streaming access (an ongoing cat-and-mouse since 2024). The engine keeps `yt-dlp` current on its own: it checks PyPI at startup and every 24 hours, installs a newer release, checks that it imports and reports the right version, and puts the previous copy back if it does not. When an update lands, the popup says a restart finishes it.
  - Manual update on Linux/macOS:
    ```bash
    uv lock --upgrade-package yt-dlp && uv sync --no-dev
    # then restart the engine (e.g. systemctl --user restart youtube-audio-engine)
    ```
  - On Windows: bump the `yt-dlp` pin in `requirements-windows.txt`, run `launchers\windows\SETUP_Windows.cmd` again, then `launchers\windows\START_SaveZone.cmd`.
- Downloads not starting: confirm the engine is running and check `engine.log`.

Logs:
- Engine output: `engine.log`
- Restart monitor: `restart.log`

---

## Uninstall and cleanup

1. Remove the extension from the browser's extensions page.
2. Stop the engine: `./launchers/linux/start_audio_engine.sh --uninstall` on Linux/macOS, or `launchers\windows\STOP_SaveZone.cmd` on Windows.
3. Delete the engine folders:
   - Linux: `~/.local/state/savezone` and `~/.config/savezone`.
   - Windows: `%LOCALAPPDATA%\SaveZone` and `%APPDATA%\SaveZone`.
4. Delete `.venv` from the project folder if you will not use it again.
5. Windows only: stop it starting with the system using `launchers\windows\DISABLE_AutoStart_Completely.cmd`.

Files you downloaded stay where they are until you delete them.

## Architecture (high-level)

- Chrome MV3 extension (popup UI + content scripts on YouTube)
- Local FastAPI/uvicorn engine on `127.0.0.1:18743` (`yt-dlp`, FFmpeg via `imageio-ffmpeg`):
  - `/stream/{id}` — resolves a playback source and returns a localhost `play_url`
  - `/audio/{id}` — streams audio to the browser **through localhost**: browsers block direct googlevideo requests from extension contexts, and DASH audio arrives as fragmented MP4 that a plain `<audio>` element cannot decode
  - Streaming always uses the muxed progressive format (itag 18, via the android client) — the most reliably accessible source
  - Downloads use the user's requested quality and automatically fall back to itag 18 (with ffmpeg audio extraction) if YouTube blocks access again
  - `/start_download` + `/downloads/*` — the download manager (progress, pause/resume/cancel, history)

---

## Development

- Run tests: `uv run pytest` for the Python suite, plus the JavaScript suites in `tests/` (each run directly with `node`, e.g. `node tests/test_download_names.js`)

---

## Reporting a bug

Open an [issue](https://github.com/AbdelrhmanUZaki/SaveZone/issues) with:

- the extension version (shown in the popup footer) and the engine version,
- your browser and OS,
- the last 30 lines of `engine.log` (on Linux in the project folder or `~/.local/state/savezone`; on Windows in `%LOCALAPPDATA%\SaveZone`).

For anything security related, report it privately rather than in a public issue.

## License

See [LICENSE](LICENSE) for details.

## Updating

The version is 1.2.0. The popup tells you when a newer release exists, with these steps:

- **Installed with git:** run `git pull` in the SaveZone folder, then open `chrome://extensions` and press Reload on SaveZone.
- **Installed from a ZIP:** download the latest release ZIP, replace the SaveZone folder with the new one, then open `chrome://extensions` and press Reload.
- **Chrome Web Store:** if SaveZone is published there, updates install by themselves.

The check runs at most once a day through `api.github.com`. The engine updates itself separately; see the downloads section below.

## What SaveZone downloads by itself

Three things leave this machine's disk or network footprint, all of them for YouTube playback. Each one can be refused.

### 1. yt-dlp-ejs, YouTube's challenge scripts

- **What:** a small pure-Python package (`yt-dlp-ejs`, a few hundred KB), installed with pip from PyPI.
- **Why:** since late 2025 YouTube signs its stream URLs with a JavaScript challenge. Without the scripts that solve it, the clients that hand over audio-only formats answer with an empty list and playback ends as "no playable audio".
- **Where:** PyPI, package `yt-dlp-ejs`, no other dependency is pulled in.
- **Refuse it:** set `SAVEZONE_NO_CHALLENGE_SCRIPTS=1`, or `"challenge_scripts_download": false` in the engine's `settings.json`. Nothing is downloaded; the Diagnostics panel says challenge scripts are off and YouTube playback may fail. When the scripts are allowed but the package is missing (a uv venv without pip, or a failed install), yt-dlp fetches the same scripts from GitHub once.

### 2. Deno 2.9.9, the JavaScript runtime

- **What:** one archive, about 45 MB, unpacked into the engine's state folder (`~/.local/state/savezone/js-runtime` on Linux, `%LOCALAPPDATA%\SaveZone\js-runtime` on Windows).
- **Why:** the challenge above is JavaScript, so yt-dlp needs a runtime to run it.
- **Where:** `https://github.com/denoland/deno/releases/download/v2.9.9/<asset>`, one pinned build rather than "latest".
- **Checksum:** the sha256 of each asset is pinned in `js_runtime.py`. An archive that does not match is refused and nothing is written.
- **Refuse it:** set `SAVEZONE_NO_JS_RUNTIME_DOWNLOAD=1`, or `"js_runtime_download": false` in `settings.json`. Nothing is downloaded, the engine runs on whatever runtime it can find on the machine, and the panel says challenge scripts may fail without one.

### 3. The downloader update (yt-dlp itself)

- **What:** a newer `yt-dlp` wheel from PyPI, only when the background check finds one.
- **When it installs:** at the next engine start, by a pre-flight step in the launcher, in a process that has not loaded yt-dlp. It never installs under a running engine.
- **Refuse it:** set `SAVEZONE_NO_UPDATE_CHECK=1`; the check never runs, so nothing is recorded and nothing is installed.
