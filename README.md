<p align="center">
  <img src="icons/icon128.svg" width="128" height="128" alt="SaveZone Logo">
</p>

# 🎧 SaveZone

**100% Reliability. 0% Bandwidth Waste. No Subscription. No Server Costs.**

A free Chrome extension that plays YouTube videos as audio-only (saving ~90% bandwidth) and downloads videos/audio with advanced format options — all processing happens on YOUR computer.

---

## 🤔 Why "SaveZone"?

The name says it all — **SaveZone saves you everything**:

| What You Save | Example |
|---------------|---------|
| **Bandwidth** | 1-hour music playlist: ~3 MB (audio) vs ~50 MB (video) — that's **94% less** |
| **Time** | Audio loads instantly, no waiting for HD video to buffer |
| **Storage** | Audio files are ~10x smaller than video downloads |
| **Battery** | No GPU video decoding = hours more battery life |
| **Money** | Free alternative to $13.99/month YouTube Premium |
| **Sanity** | Listen while coding, exercising, or sleeping without video distraction |

**Real scenario:** Listening to a 3-hour podcast daily for a month:
- **With video:** ~4.5 GB bandwidth used
- **With SaveZone:** ~270 MB bandwidth used
- **You save:** ~4.2 GB per month

---

## 🤔 Why This Exists

**The Problem:** YouTube Premium costs money, but you just want to listen to music/podcasts while coding, working, or exercising. Streaming video consumes massive bandwidth for audio-only use cases.

**The Solution:** This extension extracts the audio stream directly from YouTube and plays it through a custom audio player — no video data downloaded. You get:
- **90% less bandwidth** — no video streams, just audio
- **Battery savings** — no GPU video decoding
- **100% free** — no subscription, no ads, no server costs
- **Your data stays private** — all processing happens locally on YOUR machine

**Why Local Engine? (and not just a Chrome Store app?)**  
The decision to utilize a **Local Engine** architecture rather than a standalone Chrome Store extension is driven by three critical factors: **Capability, Sustainability, and Resilience.** 

1. **Capability:** Standard browser extensions are technically 'sandboxed,' meaning they lack the native permissions to execute high-performance binary tools like `yt-dlp` and `FFmpeg` required for high-quality media extraction and merging. 
2. **Sustainability:** By decentralizing the processing to the user's local machine, we eliminate the massive server and bandwidth costs that would otherwise force a 'Free' project into a paid subscription model. 
3. **Resilience:** This approach provides ultimate resilience against IP-blocking; while a centralized cloud server would be quickly blacklisted by streaming platforms, a local engine operates using the user’s own connection, ensuring a private, direct, and 'unstoppable' pipeline that remains 100% free and privacy-focused forever.

---

## ✨ Features

### 🔗 Native YouTube Integration — Built Into the Action Bar

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **In-Page Power Toggle** | Adds an **'SZ ON/OFF'** button directly under the video | Instant switching without opening the extension popup |
| **Instant Download** | Adds an **'SZ Download'** button to the YouTube action bar | Trigger the download panel with one click |
| **Visual Sync** | Reflects your settings in real-time on the page | Seamless, native-feeling experience |

---

### 🎵 Audio Player — Music Without Video

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **Audio-Only Playback** | Strips video data, plays only audio stream | Saves ~90% bandwidth vs streaming video |
| **Per-Tab Control** | Enable audio mode in one tab, watch normal video in another | Use audio + video simultaneously |
| **Smart Resume** | Toggle between audio and video modes seamlessly | Never lose your place in a video |
| **Hides YouTube Player** | Shows beautiful audio-only overlay instead of video | Cleaner, distraction-free experience |

**Playback Controls:**
- Play / Pause / Skip ±10s
- Volume slider with mute toggle
- Speed control (0.25x → 3x)
- Progress bar with seek
- Media Session API (works with OS media controls/keyboard)

---

### 📊 Bandwidth Tracking — See Your Savings

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **Bandwidth Saved Counter** | Shows MB/GB saved by using audio mode | Quantifies your savings |
| **Listening History** | Tracks time spent listening by day/week/month | See your listening habits |
| **Comparison Reference** | Compare against 480p/720p/1080p/4K video | Shows real-world comparison |
| **Used Data Counter** | Tracks actual audio data consumed | Know exactly what you're using |

**Why track?** Most people don't realize how much bandwidth video streaming wastes. This shows you the exact savings in numbers.

---

### 📥 Download Manager — Flexible Format Selection

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **Video Downloads** | Download in 360p, 720p, 1080p, 4K, etc. | Get the quality you need |
| **Audio-Only Downloads** | Extract audio (M4A/AAC) | Perfect for music/podcasts |
| **Merged Output** | Combine video + audio into single MP4 | Works on any device |
| **Best Audio Auto-Select** | Automatically merges best available audio | Zero configuration needed |
| **Custom Audio Selection** | Choose specific audio quality to merge | Fine-tune your downloads |
| **Format Caching** | Remembers format list for instant switching | Faster workflow |
| **Smart Rename** | Handles duplicate filenames automatically | Never lose files |

**Basic vs Advanced Mode:**
- **Basic:** Simple video/audio tabs with quality tiers
- **Advanced:** Full format table with codec, FPS, size, container info + sorting + filtering

---

### 🎛️ Smart Settings

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **Global Extension Toggle** | Set default ON/OFF for all new tabs | Apply once, forget |
| **Focus Mode** | Hide YouTube distractions (comments, sidebar, shorts) | Cleaner listening |
| **RTL Title Fix** | Fixes right-to-left language display | Works with Arabic/Hebrew titles |
| **Auto Play Toggle** | Control whether audio auto-plays on load | User preference |
| **Miniplayer Opacity** | Adjust overlay transparency | Blend with page |
| **Custom Download Path** | Save files anywhere you want | Organize your downloads |
| **Theme Toggle** | Light/Dark mode | Match your preference |

---

### 🔧 Engine Management

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **Auto-Install** | Installs Python + uv automatically if missing | Zero manual setup |
| **Background Service** | Runs invisibly at login | Always ready when you need it |
| **Real-time Status** | Shows engine online/offline in popup | Know when it's working |
| **Setup Guide** | Walks you through installation if needed | Never get stuck |
| **Health Monitoring** | Auto-restarts if engine becomes unresponsive | 100% reliability |
| **Exponential Backoff** | Restart delays: 5s → 10s → 20s → 60s max | Prevents restart loops |
| **Log Rotation** | Keeps 5 log files, 10MB each | Disk space management |

---

### 📈 Download Management

| Feature | What It Does | Why It Matters |
|---------|-------------|----------------|
| **Live Progress** | Real-time speed and percentage | Know download status |
| **Pause/Resume** | Control downloads mid-flight | Flexible workflow |
| **Cancel Downloads** | Stop unwanted downloads | Save bandwidth |
| **History Tracking** | View past downloads with status | Audit your downloads |
| **Reveal in Folder** | Open file location with one click | Find your files fast |

---

## 📋 Requirements

1. **Chrome Browser** (or any Chromium-based: Edge, Brave, Arc, etc.)
2. **Python 3.8+** — installed automatically if missing
3. **uv package manager** — installed automatically if missing
4. **yt-dlp + FFmpeg** — installed automatically via `uv sync`

That's it. No manual installation, no command-line knowledge required.

---

## 🚀 Installation

### Step 1: Install Chrome Extension

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select this project folder
5. Extension icon appears in toolbar ✅

### Step 2: Start the Engine

The engine is a local Python server that handles audio extraction. Use the provided scripts:

#### Temporary Mode (Terminal stays open)
| Platform | Command |
|----------|---------|
| Mac/Linux | `./start_audio_engine.sh` |
| Windows | Double-click `start_audio_engine.bat` |

#### Permanent Background Service (Runs at login)
| Platform | Command |
|----------|---------|
| Mac/Linux | `./start_audio_engine.sh --install` |
| Windows | `start_audio_engine.bat --install` |

#### Uninstall Service
| Platform | Command |
|----------|---------|
| Mac/Linux | `./start_audio_engine.sh --uninstall` |
| Windows | `start_audio_engine.bat --uninstall` |

---

## 📖 How to Use

### 🎵 Playing Audio Only

1. Ensure engine is running (see [Installation](#step-2-start-the-engine))
2. Go to any YouTube video
3. Click extension icon in toolbar
4. Toggle the **power switch** to enable audio mode
5. Enjoy music! 🎧

**Tip:** For global default, click **Settings (gear)** → Enable "Global Extension Enable"

### 📥 Downloading Videos

1. Go to YouTube video
2. Click extension icon
3. Click **Download Audio/Video** button
4. Choose **Basic** (simple) or **Advanced** (full control)
5. Select quality and click download
6. File saves to your download folder

### 🔀 Merging Custom Audio

1. In Advanced mode → Videos tab
2. Find a video-only format (no audio badge)
3. Select audio quality from dropdown
4. Size shows combined video + audio
5. Download auto-merges them

---

## ⚙️ Configuration

### Change Download Location
1. Extension popup → Settings (gear icon)
2. Click folder icon next to path
3. Enter new path → Confirm

**Default:** `~/Downloads`

### Focus Mode Settings
1. Extension popup → Settings
2. Toggle elements to hide:
   - **Comments** — Remove comment section
   - **Sidebar** — Hide recommended videos
   - **End Screen** — Remove video suggestions
   - **Shorts** — Hide YouTube Shorts feed

### Overlay Styles
Customize the audio player overlay appearance:
1. Extension popup → Settings
2. Select overlay style:
   - **Thumbnail** — Shows video thumbnail with controls
   - **Minimal** — Clean, minimal design
   - **Waveform** — Audio waveform visualization
   - **Gradient** — Gradient background effect

---

## 🔧 Troubleshooting

### "Engine offline" error
**Cause:** Python server not running

**Fix:**
- Temporary: Run `./start_audio_engine.sh` (Mac/Linux) or `start_audio_engine.bat` (Windows)
- Permanent: Run with `--install` flag

### Downloads not starting
- Restart the engine
- Check firewall/antivirus settings

### Audio stops after a while
- The engine encountered an error
- Reinstall service: `--uninstall` then `--install`

### Extension not working in new tab
- Extension is disabled by default
- Use power toggle or enable "Global Extension Enable"

### Engine auto-closes
- Temporary mode requires terminal to stay open
- Use `--install` for permanent background service

### Engine keeps restarting
- Check `engine.log` for errors
- Max 5 restarts per hour, then stops
- Restart with: `./start_audio_engine.sh`

### Engine shows "Checking engine..."
- Server may be unresponsive
- Health monitor should auto-restart
- Check logs: `tail -f engine.log`

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Chrome Extension                         │
├─────────────────────────────────────────────────────────────┤
│  popup.html/js     │  content.js      │  background.js     │
│  (UI Controls)      │  (YouTube Page)  │  (Service Worker) │
│                     │                   │                   │
│  • Play controls    │  • Audio player  │  • State mgmt     │
│  • Settings         │  • Overlay       │  • Message relay  │
│  • Downloads        │  • Focus mode    │  • Downloads      │
└──────────┬──────────────────────────────────────────────────┘
           │ localhost:8000
           ▼
┌─────────────────────────────────────────────────────────────┐
│                    Python Server (Local)                     │
├─────────────────────────────────────────────────────────────┤
│  FastAPI + uvicorn                                           │
│                                                              │
│  /stream/{id}     → Extracts audio URL via yt-dlp           │
│  /formats/{id}    → Returns all available formats           │
│  /start_download  → Downloads with progress tracking         │
│  /downloads/*     → Pause/resume/cancel downloads           │
│                                                              │
│  Dependencies: yt-dlp, FFmpeg (via imageio-ffmpeg)          │
└─────────────────────────────────────────────────────────────┘
```

**Why this architecture?**
- **Chrome Extension (JS):** Can't run Python directly, handles UI and page injection
- **Python Server:** yt-dlp requires Python, runs locally to avoid server costs
- **Background Service:** Keeps Python running invisibly at login
- **Health Monitor (run_engine.sh):** Wraps uvicorn with auto-restart, log rotation, and process monitoring

---

## 📦 Tech Stack

| Layer | Technology | Purpose |
|-------|------------|---------|
| **Extension UI** | HTML/CSS/JS (Manifest V3) | User interface |
| **Content Script** | JavaScript | Injected into YouTube pages |
| **Background Worker** | JavaScript (Service Worker) | State management, messaging |
| **Backend API** | FastAPI (Python) | yt-dlp integration |
| **Download Engine** | yt-dlp + FFmpeg | Stream extraction & merging |
| **Package Manager** | uv | Fast Python dependency management |
| **Health Monitor** | Bash/PowerShell | Auto-restart, log rotation, process monitoring |
| **Testing** | pytest | 153 unit tests for engine wrapper |

---

## 📄 License

MIT License — Free forever, no strings attached.

---

## 👤 Author

**Abdelrahman Zaki**
- [LinkedIn](https://linkedin.com/in/abdelrhmanuzaki)
