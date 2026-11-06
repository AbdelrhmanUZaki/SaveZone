import json
import os
import re
import subprocess
import sys
import threading
import time
import traceback
import urllib.request
import uuid
from urllib.parse import urlencode
from contextlib import asynccontextmanager
from pathlib import Path

import imageio_ffmpeg
import uvicorn
import yt_dlp
from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel


class SavePathRequest(BaseModel):
    path: str


FFMPEG_PATH = imageio_ffmpeg.get_ffmpeg_exe()
API_AUTH_TOKEN = "savezone-local-2026"

# Resolved stream URLs are cached so /stream followed by /audio doesn't
# extract the same video twice. googlevideo URLs live ~6h; refresh hourly.
STREAM_URL_TTL_SECONDS = 3600
_stream_url_cache: dict[str, dict] = {}
_stream_url_cache_lock = threading.Lock()

# Persist the chosen save folder so it survives engine restarts.
SETTINGS_DIR = Path(
    os.environ.get("XDG_CONFIG_HOME", str(Path.home() / ".config"))
) / "savezone"
SETTINGS_FILE = SETTINGS_DIR / "settings.json"


def load_persisted_save_path() -> Path | None:
    try:
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        path = Path(os.path.expanduser(str(data.get("save_path", "")))).resolve()
        if path.is_dir():
            return path
    except (OSError, ValueError):
        pass
    return None


def persist_save_path(path: Path) -> None:
    try:
        SETTINGS_DIR.mkdir(parents=True, exist_ok=True)
        SETTINGS_FILE.write_text(
            json.dumps({"save_path": str(path)}), encoding="utf-8"
        )
    except OSError:
        traceback.print_exc()


SAVE_PATH = Path(os.path.expanduser("~/Downloads")).resolve()
_persisted_path = load_persisted_save_path()
if _persisted_path is not None:
    SAVE_PATH = _persisted_path

@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    shutdown_active_downloads()


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^((chrome-extension|moz-extension)://.*|https://([a-z0-9-]+\.)?youtube\.com)$",
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["X-SaveZone-Auth", "Content-Type"],
    # The content script runs on https://youtube.com and calls this localhost
    # engine; Private Network Access preflights require this to pass.
    allow_private_network=True,
)

ACTIVE_DOWNLOADS: dict[str, dict] = {}
_downloads_lock = threading.Lock()
TERMINAL_DOWNLOAD_STATES = {"finished", "cancelled", "error", "already_exists"}


def require_auth(x_savezone_auth: str | None) -> None:
    if x_savezone_auth != API_AUTH_TOKEN:
        raise HTTPException(status_code=401, detail="Unauthorized")


def resolve_save_path(path_str: str) -> Path:
    clean_path = Path(os.path.expanduser(path_str.strip())).resolve()
    return clean_path


def set_save_path_internal(path: Path) -> None:
    global SAVE_PATH
    SAVE_PATH = path.resolve()
    persist_save_path(SAVE_PATH)


def ensure_basename_filename(filename: str) -> str:
    candidate = filename.strip()
    if not candidate:
        raise HTTPException(status_code=400, detail="Filename is required")

    if Path(candidate).name != candidate:
        raise HTTPException(
            status_code=400, detail="Filename must not contain directories"
        )

    if "/" in candidate or "\\" in candidate:
        raise HTTPException(
            status_code=400, detail="Filename must not contain path separators"
        )

    return candidate


def ensure_within_save_path(path_value: str | Path) -> Path:
    candidate = Path(path_value).expanduser().resolve()
    try:
        candidate.relative_to(SAVE_PATH)
    except ValueError as exc:
        raise HTTPException(
            status_code=400, detail="Path escapes the save directory"
        ) from exc
    return candidate


def is_tracked_completed_path(path: Path) -> bool:
    with _downloads_lock:
        for download in ACTIVE_DOWNLOADS.values():
            if download.get("state") not in {"finished", "already_exists"}:
                continue
            tracked_path = download.get("path")
            if tracked_path and Path(tracked_path).resolve() == path:
                return True
    return False


def sanitize_video_id(video_id: str) -> str:
    if not re.match(r"^[a-zA-Z0-9_-]{11}$", video_id):
        raise HTTPException(status_code=400, detail="Invalid video ID format")
    return video_id


def record_download_output(dl_id: str, filename: str | None) -> None:
    if not filename:
        return

    try:
        resolved = Path(filename).resolve()
    except OSError:
        return

    with _downloads_lock:
        if dl_id not in ACTIVE_DOWNLOADS:
            return
        ACTIVE_DOWNLOADS[dl_id]["path"] = str(resolved)


def get_download_final_path(
    dl_id: str, fallback_filename: str | None, video_id: str
) -> Path:
    with _downloads_lock:
        tracked_path = ACTIVE_DOWNLOADS.get(dl_id, {}).get("path")

    if tracked_path:
        return Path(tracked_path).resolve()

    fallback_name = (
        ensure_basename_filename(fallback_filename)
        if fallback_filename
        else f"{video_id}.mp4"
    )
    return (SAVE_PATH / fallback_name).resolve()


def get_ydl_common_opts(pin_android: bool = False) -> dict:
    class _NullYdlLogger:
        def debug(self, _msg: str) -> None:
            return

        def warning(self, _msg: str) -> None:
            return

        def error(self, _msg: str) -> None:
            return

    opts = {
        "ffmpeg_location": FFMPEG_PATH,
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "logger": _NullYdlLogger(),
        "noplaylist": True,
        "nocheckcertificate": True,
    }
    if pin_android:
        # Only for playback: format 18 (the streaming source) comes from the
        # android client. Downloads and format listings must NOT pin clients —
        # YouTube's SABR experiment can strip android's DASH URLs entirely,
        # while the default clients negotiate full access.
        opts["extractor_args"] = {
            "youtube": {"player_client": ["android", "web"]}
        }
    return opts


@app.get("/ping")
async def ping():
    return {"status": "ok", "mode": os.getenv("ENGINE_MODE", "manual")}


@app.get("/formats/{video_id}")
async def get_formats(
    video_id: str, x_savezone_auth: str | None = Header(default=None)
):
    require_auth(x_savezone_auth)
    video_id = sanitize_video_id(video_id)

    try:
        with yt_dlp.YoutubeDL(get_ydl_common_opts()) as ydl:  # type: ignore[arg-type]
            info = ydl.extract_info(
                f"https://www.youtube.com/watch?v={video_id}", download=False
            )

            all_formats: list = info.get("formats") or []
            audio_formats: list = []
            video_formats: list = []

            video_codec_pref = ["av01", "vp9", "vp09", "avc1", "h264"]
            audio_codec_pref = ["opus", "vorbis", "mp4a", "aac"]

            def video_codec_rank(vcodec: str) -> int:
                v = (vcodec or "").lower()
                for i, pref in enumerate(video_codec_pref):
                    if pref in v:
                        return i
                return 99

            def audio_codec_rank(acodec: str) -> int:
                a = (acodec or "").lower()
                for i, pref in enumerate(audio_codec_pref):
                    if pref in a:
                        return i
                return 99

            for fmt in all_formats:
                vcodec = fmt.get("vcodec")
                acodec = fmt.get("acodec")
                filesize = fmt.get("filesize") or fmt.get("filesize_approx")
                height = fmt.get("height")
                width = fmt.get("width")
                format_id = fmt.get("format_id")
                ext = fmt.get("ext")
                fps = round(fmt.get("fps") or 0)

                if (vcodec == "none" or not vcodec) and (acodec != "none" and acodec):
                    audio_formats.append(
                        {
                            "format_id": format_id,
                            "ext": ext or "unknown",
                            "abr": round(fmt.get("abr", 0) or 0),
                            "filesize": filesize,
                            "acodec": acodec,
                            "codec_rank": audio_codec_rank(acodec),
                            "quality_label": f"{round(fmt.get('abr', 0) or 0)} kbps",
                        }
                    )
                elif (vcodec != "none" and vcodec) and height:
                    video_formats.append(
                        {
                            "format_id": format_id,
                            "ext": ext or "mp4",
                            "resolution": f"{height}p",
                            "height": height,
                            "width": width,
                            "filesize": filesize,
                            "fps": fps,
                            "vcodec": vcodec,
                            "codec_rank": video_codec_rank(vcodec),
                            "has_audio": bool(acodec and acodec != "none"),
                            "quality_label": f"{height}p"
                            + (f" {fps}fps" if fps else ""),
                        }
                    )

            audio_formats = sorted(
                audio_formats, key=lambda item: item["abr"], reverse=True
            )
            video_formats = sorted(
                video_formats,
                key=lambda item: (item["height"], item["fps"] or 0),
                reverse=True,
            )

            def dedupe_audio(formats: list[dict]) -> list[dict]:
                seen: dict[int, dict] = {}
                for fmt in formats:
                    bucket = round(fmt["abr"] / 32) * 32
                    if (
                        bucket not in seen
                        or fmt["codec_rank"] < seen[bucket]["codec_rank"]
                    ):
                        seen[bucket] = fmt
                return sorted(seen.values(), key=lambda item: item["abr"], reverse=True)

            def dedupe_video(formats: list[dict]) -> list[dict]:
                seen: dict[int, dict] = {}
                for fmt in formats:
                    height = fmt["height"]
                    if height not in seen:
                        seen[height] = fmt
                    else:
                        existing = seen[height]
                        if fmt["codec_rank"] < existing["codec_rank"]:
                            seen[height] = fmt
                        elif fmt["codec_rank"] == existing["codec_rank"] and (
                            fmt["fps"] or 0
                        ) > (existing["fps"] or 0):
                            seen[height] = fmt
                return sorted(
                    seen.values(), key=lambda item: item["height"], reverse=True
                )

            return {
                "title": info.get("title", "YouTube Video"),
                "audio_formats": dedupe_audio(audio_formats),
                "audio_formats_all": audio_formats,
                "video_formats": dedupe_video(video_formats),
                "video_formats_all": video_formats,
            }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/downloads/status")
async def get_downloads_status(x_savezone_auth: str | None = Header(default=None)):
    require_auth(x_savezone_auth)

    with _downloads_lock:
        active_list = []
        historical_keys = []

        for dl_id, download in list(ACTIVE_DOWNLOADS.items()):
            if download.get("state") in TERMINAL_DOWNLOAD_STATES:
                historical_keys.append((dl_id, download.get("completedTime", 0)))
            active_list.append(download.copy())

        if len(historical_keys) > 20:
            historical_keys.sort(key=lambda item: item[1])
            excess = len(historical_keys) - 20
            for key, _ in historical_keys[:excess]:
                del ACTIVE_DOWNLOADS[key]
                active_list = [
                    download for download in active_list if download.get("id") != key
                ]

    return {"downloads": active_list}


@app.get("/downloads/clear_history")
async def clear_download_history(x_savezone_auth: str | None = Header(default=None)):
    require_auth(x_savezone_auth)

    with _downloads_lock:
        for dl_id, download in list(ACTIVE_DOWNLOADS.items()):
            if download.get("state") in TERMINAL_DOWNLOAD_STATES:
                del ACTIVE_DOWNLOADS[dl_id]
    return {"status": "success"}


def shutdown_active_downloads() -> None:
    # Mark in-flight downloads as cancelled so workers can stop promptly.
    with _downloads_lock:
        now = time.time()
        for download in ACTIVE_DOWNLOADS.values():
            if download.get("state") in TERMINAL_DOWNLOAD_STATES:
                continue
            download["action"] = "cancelled"
            download["state"] = "cancelled"
            download["completedTime"] = now
            download["speed"] = "Stopped"


@app.get("/reveal")
async def reveal_file(path: str, x_savezone_auth: str | None = Header(default=None)):
    require_auth(x_savezone_auth)

    target_path = ensure_within_save_path(path)
    if not target_path.exists():
        raise HTTPException(status_code=404, detail="File not found")
    if not is_tracked_completed_path(target_path):
        raise HTTPException(
            status_code=403, detail="Path is not a tracked completed download"
        )

    folder = target_path.parent
    if os.name == "nt":
        os.startfile(folder)  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(folder)])
    else:
        subprocess.Popen(["xdg-open", str(folder)])
    return {"status": "ok"}


@app.get("/settings/save_path")
async def get_save_path(x_savezone_auth: str | None = Header(default=None)):
    require_auth(x_savezone_auth)
    return {"save_path": str(SAVE_PATH)}


@app.post("/settings/save_path")
async def set_save_path(
    body: SavePathRequest, x_savezone_auth: str | None = Header(default=None)
):
    require_auth(x_savezone_auth)
    global SAVE_PATH

    try:
        clean_path = resolve_save_path(body.path)
        if clean_path.is_dir():
            set_save_path_internal(clean_path)
            return {"status": "ok", "save_path": str(clean_path)}

        clean_path.mkdir(parents=True, exist_ok=True)
        set_save_path_internal(clean_path)
        return {"status": "ok", "save_path": str(clean_path)}
    except Exception as exc:
        traceback.print_exc()
        return {"status": "error", "message": f"Invalid path: {str(exc)}"}


@app.get("/check_file_exists")
async def check_file_exists(
    filename: str, x_savezone_auth: str | None = Header(default=None)
):
    require_auth(x_savezone_auth)

    safe_filename = ensure_basename_filename(filename)
    final_path = SAVE_PATH / safe_filename
    exists = final_path.exists()

    if exists:
        base, ext = os.path.splitext(safe_filename)
        counter = 1
        while True:
            new_name = f"{base}_old{counter}{ext}"
            if not (SAVE_PATH / new_name).exists():
                break
            counter += 1
        return {"exists": True, "new_filename": f"{base}_old{counter}{ext}"}
    return {"exists": False}


@app.get("/start_download/{video_id}")
async def start_download(
    video_id: str,
    format_id: str | None = None,
    filename: str | None = None,
    x_savezone_auth: str | None = Header(default=None),
):
    require_auth(x_savezone_auth)
    video_id = sanitize_video_id(video_id)
    safe_filename = ensure_basename_filename(filename) if filename else None

    dl_id = str(uuid.uuid4())
    renamed_old = False
    renamed_path = None

    if safe_filename:
        final_path = SAVE_PATH / safe_filename
        if final_path.exists():
            base, ext = os.path.splitext(safe_filename)
            counter = 1
            while True:
                new_name = f"{base}_old{counter}{ext}"
                new_path = SAVE_PATH / new_name
                if new_path.exists():
                    counter += 1
                    continue
                try:
                    final_path.rename(new_path)
                    renamed_old = True
                    renamed_path = new_path
                    break
                except OSError:
                    counter += 1
                    if counter > 100:
                        raise HTTPException(
                            status_code=500, detail="Could not find available filename"
                        )

    is_merged = ("+" in format_id or "bestaudio" in format_id) if format_id else False
    dl_entry = {
        "id": dl_id,
        "name": safe_filename or f"YouTube_Video_{video_id}",
        "percent": 0,
        "received": 0,
        "totalBytes": 0,
        "speed": "Starting..." if not is_merged else "Waiting for download...",
        "state": "in_progress",
        "startTime": time.time(),
        "completedTime": None,
        "path": None,
        "tmpfilename": None,
        "action": "running",
        "req_video_id": video_id,
        "req_format_id": format_id,
        "req_filename": safe_filename,
        "is_merged": is_merged,
        "phase": None,
        "_stream_count": 1,
    }

    if renamed_old and renamed_path:
        old_dl_id = str(uuid.uuid4())
        with _downloads_lock:
            ACTIVE_DOWNLOADS[old_dl_id] = {
                "id": old_dl_id,
                "name": renamed_path.name,
                "percent": 100,
                "received": renamed_path.stat().st_size,
                "totalBytes": renamed_path.stat().st_size,
                "speed": "System",
                "state": "already_exists",
                "startTime": time.time(),
                "completedTime": time.time(),
                "path": str(renamed_path.resolve()),
                "req_video_id": video_id,
                "req_format_id": format_id,
                "req_filename": safe_filename,
            }

    with _downloads_lock:
        ACTIVE_DOWNLOADS[dl_id] = dl_entry

    def progress_hook(data: dict) -> None:
        with _downloads_lock:
            if ACTIVE_DOWNLOADS[dl_id].get("action") in ["paused", "cancelled"]:
                raise ValueError("User Halted")

        record_download_output(dl_id, data.get("filename"))

        if data["status"] == "downloading":
            total_bytes = (
                data.get("total_bytes") or data.get("total_bytes_estimate") or 0
            )
            downloaded = data.get("downloaded_bytes", 0)
            percent = (
                round((downloaded / total_bytes) * 100, 1) if total_bytes > 0 else 0
            )
            raw_speed = data.get("_speed_str", "0 B/s")
            clean_speed = re.sub(
                r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])", "", raw_speed
            ).strip()

            with _downloads_lock:
                is_merged_check = ACTIVE_DOWNLOADS[dl_id].get("is_merged", False)
                if is_merged_check:
                    stream_num = ACTIVE_DOWNLOADS[dl_id].get("_stream_count", 1)
                    if stream_num == 1:
                        ACTIVE_DOWNLOADS[dl_id]["phase"] = "1/3 Downloading video..."
                    elif stream_num == 2:
                        ACTIVE_DOWNLOADS[dl_id]["phase"] = "2/3 Downloading audio..."

                ACTIVE_DOWNLOADS[dl_id].update(
                    {
                        "percent": percent,
                        "received": downloaded,
                        "totalBytes": total_bytes,
                        "speed": clean_speed,
                        "state": "in_progress",
                        "tmpfilename": data.get("tmpfilename"),
                    }
                )

        elif data["status"] == "finished":
            record_download_output(dl_id, data.get("filename"))
            with _downloads_lock:
                is_merged_now = ACTIVE_DOWNLOADS[dl_id].get("is_merged", False)
                stream_num = ACTIVE_DOWNLOADS[dl_id].get("_stream_count", 1)
                if is_merged_now:
                    if stream_num == 1:
                        ACTIVE_DOWNLOADS[dl_id]["phase"] = (
                            "Video done - waiting for audio..."
                        )
                        ACTIVE_DOWNLOADS[dl_id]["speed"] = "1/3 Complete"
                        ACTIVE_DOWNLOADS[dl_id]["_stream_count"] = stream_num + 1
                    else:
                        ACTIVE_DOWNLOADS[dl_id]["phase"] = "3/3 Audio done - merging..."
                        time.sleep(1)

                total_bytes = ACTIVE_DOWNLOADS[dl_id].get("totalBytes") or 0
                downloaded = ACTIVE_DOWNLOADS[dl_id].get("received") or 0
                if total_bytes > 0:
                    percent = round((downloaded / total_bytes) * 100, 1)
                    ACTIVE_DOWNLOADS[dl_id]["percent"] = max(percent, 99)
                ACTIVE_DOWNLOADS[dl_id]["speed"] = "Finalizing..."

        elif data["status"] == "error":
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"state": "error", "completedTime": time.time()}
                )

    def postprocessor_hook(data: dict) -> None:
        if data["status"] == "started":
            with _downloads_lock:
                if data.get("postprocessor") == "Merger":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"speed": "Merging Video + Audio..."}
                    )
                else:
                    ACTIVE_DOWNLOADS[dl_id].update({"speed": "Finalizing..."})

    def download_task() -> None:
        # Try the user's requested format first (works again with current
        # yt-dlp). If YouTube tightens access again (the PO-token arms race),
        # fall back to the always-accessible muxed progressive format (18):
        # audio requests get the track extracted to m4a via ffmpeg.
        AUDIO_ITAGS = {
            "139", "140", "141", "249", "250", "251",
            "256", "258", "598", "599", "600", "602", "603",
        }
        requested_ext = os.path.splitext(safe_filename or "")[1].lower()
        is_audio_request = requested_ext in {".m4a", ".opus"} or (
            format_id
            and all(
                part == "bestaudio" or part in AUDIO_ITAGS
                for part in format_id.split("+")
            )
        )
        mode = "audio" if is_audio_request else "video"

        def build_opts(fmt: str) -> dict:
            opts = {
                **get_ydl_common_opts(pin_android=(fmt == "18")),
                "format": fmt,
                "outtmpl": str(SAVE_PATH / "%(title)s.%(ext)s"),
                "quiet": True,
                "progress_hooks": [progress_hook],
                "postprocessor_hooks": [postprocessor_hook],
                "merge_output_format": "mp4",
            }
            if safe_filename:
                base, _ext = os.path.splitext(safe_filename)
                opts["outtmpl"] = str(SAVE_PATH / f"{base}.%(ext)s")
            # Only the fallback path needs audio extraction.
            if fmt == "18" and mode == "audio":
                opts["postprocessors"] = [
                    {
                        "key": "FFmpegExtractAudio",
                        "preferredcodec": "m4a",
                        "preferredquality": "0",
                    }
                ]
            return opts

        try:
            last_error: Exception | None = None
            for fmt in (format_id or "best", "18"):
                try:
                    with yt_dlp.YoutubeDL(build_opts(fmt)) as ydl:  # type: ignore[arg-type]
                        ydl.download(
                            [f"https://www.youtube.com/watch?v={video_id}"]
                        )
                    last_error = None
                    break
                except ValueError:
                    raise  # user halted — do not retry
                except Exception as exc:
                    last_error = exc
                    with _downloads_lock:
                        ACTIVE_DOWNLOADS[dl_id]["phase"] = (
                            "Format unavailable — falling back..."
                        )
            if last_error is not None:
                raise last_error

            with _downloads_lock:
                should_finalize = ACTIVE_DOWNLOADS.get(dl_id, {}).get("action") not in [
                    "paused",
                    "cancelled",
                ]

            if should_finalize:
                # Resolve the final output path outside the lock to avoid nested lock acquisition.
                final_path = get_download_final_path(dl_id, safe_filename, video_id)
                if mode == "audio" and safe_filename and not final_path.exists():
                    # Audio extraction may change the extension (e.g. .webm
                    # requested → .m4a extracted); try the known candidates.
                    base, _ext = os.path.splitext(safe_filename)
                    for cand_ext in (".m4a", ".mp4", ".webm", ".opus"):
                        candidate = SAVE_PATH / f"{base}{cand_ext}"
                        if candidate.exists():
                            final_path = candidate
                            break
                final_size = final_path.stat().st_size if final_path.exists() else 0

            with _downloads_lock:
                if ACTIVE_DOWNLOADS.get(dl_id, {}).get("action") not in [
                    "paused",
                    "cancelled",
                ]:
                    ACTIVE_DOWNLOADS[dl_id]["path"] = str(final_path)
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {
                            "percent": 100,
                            "state": "finished",
                            "completedTime": time.time(),
                            "speed": "Done",
                            "totalBytes": final_size,
                            "name": final_path.name,
                        }
                    )
        except ValueError as exc:
            if str(exc) != "User Halted":
                with _downloads_lock:
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {
                            "state": "error",
                            "error": str(exc),
                            "completedTime": time.time(),
                        }
                    )
        except Exception as exc:
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"state": "error", "error": str(exc), "completedTime": time.time()}
                )
        finally:
            with _downloads_lock:
                if ACTIVE_DOWNLOADS[dl_id].get("action") == "paused":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"state": "paused", "speed": "Paused"}
                    )
                elif ACTIVE_DOWNLOADS[dl_id].get("action") == "cancelled":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"state": "cancelled", "completedTime": time.time()}
                    )
                    tmp = ACTIVE_DOWNLOADS[dl_id].get("tmpfilename")
                    if tmp and os.path.exists(tmp):
                        try:
                            os.remove(tmp)
                        except OSError:
                            pass

    threading.Thread(target=download_task, daemon=True).start()
    return {"status": "downloading", "download_id": dl_id, "renamed_old": renamed_old}


@app.get("/downloads/{dl_id}/pause")
async def pause_download(
    dl_id: str, x_savezone_auth: str | None = Header(default=None)
):
    require_auth(x_savezone_auth)

    with _downloads_lock:
        if (
            dl_id in ACTIVE_DOWNLOADS
            and ACTIVE_DOWNLOADS[dl_id]["state"] == "in_progress"
        ):
            ACTIVE_DOWNLOADS[dl_id]["action"] = "paused"
            ACTIVE_DOWNLOADS[dl_id]["state"] = "paused"
            return {"status": "success"}
    raise HTTPException(status_code=400, detail="Invalid download or state")


@app.get("/downloads/{dl_id}/resume")
async def resume_download(
    dl_id: str, x_savezone_auth: str | None = Header(default=None)
):
    require_auth(x_savezone_auth)

    with _downloads_lock:
        if dl_id not in ACTIVE_DOWNLOADS or ACTIVE_DOWNLOADS[dl_id]["state"] not in [
            "paused",
            "error",
        ]:
            raise HTTPException(status_code=400, detail="Invalid download or state")

        download = ACTIVE_DOWNLOADS[dl_id].copy()
        ACTIVE_DOWNLOADS[dl_id]["action"] = "running"
        ACTIVE_DOWNLOADS[dl_id]["state"] = "in_progress"

    def progress_hook(data: dict) -> None:
        with _downloads_lock:
            if ACTIVE_DOWNLOADS[dl_id]["action"] in ["paused", "cancelled"]:
                raise ValueError("User Halted")

        record_download_output(dl_id, data.get("filename"))

        if data["status"] == "downloading":
            total_bytes = (
                data.get("total_bytes") or data.get("total_bytes_estimate") or 0
            )
            downloaded = data.get("downloaded_bytes", 0)
            percent = (
                round((downloaded / total_bytes) * 100, 1) if total_bytes > 0 else 0
            )
            raw_speed = data.get("_speed_str", "0 B/s")
            clean_speed = re.sub(
                r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])", "", raw_speed
            ).strip()
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {
                        "percent": percent,
                        "received": downloaded,
                        "totalBytes": total_bytes,
                        "speed": clean_speed,
                        "state": "in_progress",
                        "tmpfilename": data.get("tmpfilename"),
                    }
                )
        elif data["status"] == "finished":
            record_download_output(dl_id, data.get("filename"))
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"percent": 100, "speed": "Finalizing stream chunk..."}
                )
        elif data["status"] == "error":
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"state": "error", "completedTime": time.time()}
                )

    def postprocessor_hook(data: dict) -> None:
        if data["status"] == "started":
            with _downloads_lock:
                if data.get("postprocessor") == "Merger":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"speed": "Merging Audio & Video..."}
                    )
                else:
                    ACTIVE_DOWNLOADS[dl_id].update({"speed": "Post-processing..."})

    def download_task_resume() -> None:
        fmt = download["req_format_id"] if download["req_format_id"] else "best"
        outtmpl = (
            download["req_filename"]
            or f"YouTube_Video_{download['req_video_id']}.%(ext)s"
        )
        if download["req_filename"]:
            base, _ext = os.path.splitext(download["req_filename"])
            outtmpl = f"{base}.%(ext)s"
        ydl_opts = {
            **get_ydl_common_opts(pin_android=(fmt == "18")),
            "format": fmt,
            "outtmpl": str(SAVE_PATH / outtmpl),
            "progress_hooks": [progress_hook],
            "postprocessor_hooks": [postprocessor_hook],
            "merge_output_format": "mp4",
        }

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:  # type: ignore[arg-type]
                ydl.download(
                    [f"https://www.youtube.com/watch?v={download['req_video_id']}"]
                )

            with _downloads_lock:
                should_finalize = ACTIVE_DOWNLOADS.get(dl_id, {}).get("action") not in [
                    "paused",
                    "cancelled",
                ]

            if should_finalize:
                # Resolve the final output path outside the lock to avoid nested lock acquisition.
                final_path = get_download_final_path(
                    dl_id, download["req_filename"], download["req_video_id"]
                )
                final_size = final_path.stat().st_size if final_path.exists() else 0

            with _downloads_lock:
                if ACTIVE_DOWNLOADS.get(dl_id, {}).get("action") not in [
                    "paused",
                    "cancelled",
                ]:
                    ACTIVE_DOWNLOADS[dl_id]["path"] = str(final_path)
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {
                            "percent": 100,
                            "state": "finished",
                            "completedTime": time.time(),
                            "speed": "Done",
                            "totalBytes": final_size,
                            "name": final_path.name,
                        }
                    )
        except ValueError as exc:
            if str(exc) != "User Halted":
                with _downloads_lock:
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {
                            "state": "error",
                            "error": str(exc),
                            "completedTime": time.time(),
                        }
                    )
        except Exception as exc:
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"state": "error", "error": str(exc), "completedTime": time.time()}
                )
        finally:
            with _downloads_lock:
                if ACTIVE_DOWNLOADS[dl_id].get("action") == "paused":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"state": "paused", "speed": "Paused"}
                    )
                elif ACTIVE_DOWNLOADS[dl_id].get("action") == "cancelled":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"state": "cancelled", "completedTime": time.time()}
                    )
                    tmp = ACTIVE_DOWNLOADS[dl_id].get("tmpfilename")
                    if tmp and os.path.exists(tmp):
                        try:
                            os.remove(tmp)
                        except OSError:
                            pass

    threading.Thread(target=download_task_resume, daemon=True).start()
    return {"status": "success"}


@app.get("/downloads/{dl_id}/cancel")
async def cancel_download(
    dl_id: str, x_savezone_auth: str | None = Header(default=None)
):
    require_auth(x_savezone_auth)

    with _downloads_lock:
        if dl_id not in ACTIVE_DOWNLOADS:
            raise HTTPException(status_code=400, detail="Not found")

        ACTIVE_DOWNLOADS[dl_id]["action"] = "cancelled"
        if ACTIVE_DOWNLOADS[dl_id]["state"] in ["paused", "error"]:
            ACTIVE_DOWNLOADS[dl_id]["state"] = "cancelled"
            ACTIVE_DOWNLOADS[dl_id]["completedTime"] = time.time()
            tmp = ACTIVE_DOWNLOADS[dl_id].get("tmpfilename")
            if tmp and os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
    return {"status": "success"}


def select_audio_format(info: dict, format_id: str | None) -> tuple[dict | None, list]:
    """Pick the playback format from extracted info.

    Returns (chosen, ordered_formats). YouTube serves DASH itags (m4a and
    webm audio-only) as fragmented streams AND caps them at ~700KB without
    PO tokens — they die mid-playback. Muxed progressive formats (classic
    format 18, only from the android client) stream fully, so they are the
    preferred playback source; the audio-only list is still returned for
    the UI quality switcher.
    """
    all_formats: list = info.get("formats") or []
    audio_formats: list = []
    progressive: list = []
    for fmt in all_formats:
        vcodec = fmt.get("vcodec")
        acodec = fmt.get("acodec")
        entry = {
            "format_id": fmt.get("format_id"),
            "ext": fmt.get("ext"),
            "abr": fmt.get("abr", 0) or fmt.get("tbr", 0),
            "url": fmt.get("url"),
        }
        has_audio = acodec not in (None, "none")
        has_video = vcodec not in (None, "none")

        if has_audio and not has_video:
            audio_formats.append(entry)
        elif has_audio and has_video and fmt.get("ext") == "mp4":
            # Muxed progressive (itag 18/22) — full unrestricted access.
            progressive.append(entry)

    audio_formats = sorted(
        audio_formats, key=lambda item: item["abr"], reverse=True
    )
    # Smallest muxed progressive = itag 18 (360p) — least bandwidth.
    progressive = sorted(
        progressive, key=lambda item: item["abr"]
    )

    webm = [f for f in audio_formats if f.get("ext") == "webm"]
    ranked = webm if webm else list(audio_formats)
    ordered_formats = ranked + [f for f in audio_formats if f.get("ext") != "webm"]
    chosen = None

    if format_id and format_id != "null":
        chosen = next(
            (fmt for fmt in audio_formats if fmt["format_id"] == format_id),
            None,
        )
        if not chosen:
            if format_id in {"bestaudio", "high", "medium", "low"}:
                # Quality tiers cannot beat the ~700KB cap on DASH URLs —
                # always fall back to the reliable progressive source.
                chosen = None

    if not chosen:
        chosen = progressive[0] if progressive else (ranked[0] if ranked else None)
    return chosen, ordered_formats


def resolve_stream_url(video_id: str, format_id: str | None) -> dict:
    """Resolve (with cache) the googlevideo URL for playback.

    Returns {"url", "ext", "format_id", "expires"}.
    """
    cache_key = f"{video_id}:{format_id or 'default'}"
    now = time.time()
    with _stream_url_cache_lock:
        cached = _stream_url_cache.get(cache_key)
        if cached and cached["expires"] > now:
            return cached

    with yt_dlp.YoutubeDL(get_ydl_common_opts(pin_android=True)) as ydl:  # type: ignore[arg-type]
        info = ydl.extract_info(
            f"https://www.youtube.com/watch?v={video_id}", download=False
        )
    chosen, _ = select_audio_format(info, format_id)
    if not chosen:
        raise HTTPException(
            status_code=400, detail="No audio format found for this video"
        )
    entry = {
        "url": chosen["url"],
        "ext": chosen["ext"],
        "format_id": chosen["format_id"],
        "expires": now + STREAM_URL_TTL_SECONDS,
    }
    with _stream_url_cache_lock:
        _stream_url_cache[cache_key] = entry
    return entry


@app.get("/stream/{video_id}")
async def get_stream(
    request: Request,
    video_id: str,
    format_id: str | None = None,
    x_savezone_auth: str | None = Header(default=None),
):
    require_auth(x_savezone_auth)
    video_id = sanitize_video_id(video_id)

    try:
        with yt_dlp.YoutubeDL(get_ydl_common_opts(pin_android=True)) as ydl:  # type: ignore[arg-type]
            info = ydl.extract_info(
                f"https://www.youtube.com/watch?v={video_id}", download=False
            )
        chosen, ordered_formats = select_audio_format(info, format_id)
        if not chosen:
            raise HTTPException(
                status_code=400, detail="No audio format found for this video"
            )

        entry = {
            "url": chosen["url"],
            "ext": chosen["ext"],
            "format_id": chosen["format_id"],
            "expires": time.time() + STREAM_URL_TTL_SECONDS,
        }
        with _stream_url_cache_lock:
            # Cache under both the requested key and the resolved format id,
            # so the follow-up /audio call (play_url pins the format) hits.
            _stream_url_cache[f"{video_id}:{format_id or 'default'}"] = entry
            _stream_url_cache[f"{video_id}:{chosen['format_id']}"] = entry

        audio_params = {"t": API_AUTH_TOKEN}
        if chosen["format_id"]:
            audio_params["format_id"] = chosen["format_id"]
        audio_path = f"/audio/{video_id}?{urlencode(audio_params)}"

        return {
            "url": chosen["url"],
            # Browsers (esp. Brave) block direct googlevideo requests from
            # non-player contexts, so playback must go through localhost.
            "play_url": f"{str(request.base_url).rstrip('/')}{audio_path}",
            "title": info.get("title", "YouTube Audio"),
            "artist": info.get("uploader", "YouTube"),
            "duration": info.get("duration", 0),
            "bitrate": chosen["abr"],
            "formats": ordered_formats,
            "current_format_id": chosen["format_id"],
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


def require_media_auth(request: Request, x_savezone_auth: str | None) -> None:
    """Auth for media endpoints.

    <audio> elements cannot send custom headers, so the token is also
    accepted as a ?t= query parameter (embedded in play_url).
    """
    if x_savezone_auth == API_AUTH_TOKEN:
        return
    if request.query_params.get("t") == API_AUTH_TOKEN:
        return
    raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/audio/{video_id}")
def proxy_audio(
    request: Request,
    video_id: str,
    format_id: str | None = None,
    x_savezone_auth: str | None = Header(default=None),
):
    """Stream audio to the browser through the engine.

    The <audio> element cannot fetch googlevideo directly (Brave blocks it),
    so we pipe from localhost instead. The resolved URL is a progressive
    (format 18) file with unrestricted access; the client's Range header is
    forwarded so seeking keeps working when the CDN honors it.
    """
    require_media_auth(request, x_savezone_auth)
    video_id = sanitize_video_id(video_id)

    resolved = resolve_stream_url(video_id, format_id)

    upstream_headers = {"User-Agent": "Mozilla/5.0"}
    client_range = request.headers.get("range")
    if client_range:
        upstream_headers["Range"] = client_range

    try:
        upstream = urllib.request.urlopen(
            urllib.request.Request(resolved["url"], headers=upstream_headers),
            timeout=15,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Upstream fetch failed: {exc}")

    default_ct = "audio/webm" if resolved["ext"] == "webm" else "audio/mp4"
    content_type = upstream.headers.get("Content-Type", default_ct) or default_ct

    resp_headers = {"Cache-Control": "no-store", "Accept-Ranges": "bytes"}
    for header in ("Content-Range", "Content-Length"):
        value = upstream.headers.get(header)
        if value:
            resp_headers[header] = value

    def stream_upstream():
        try:
            while True:
                chunk = upstream.read(65536)
                if not chunk:
                    break
                yield chunk
        finally:
            upstream.close()

    return StreamingResponse(
        stream_upstream(),
        status_code=206 if upstream.status == 206 else 200,
        media_type=content_type,
        headers=resp_headers,
    )


if __name__ == "__main__":
    print("Starting yt-dlp local extractor API on http://127.0.0.1:18743")
    print("Engine strictly silences HTTP access logs for clean terminal output.")
    uvicorn.run(app, host="127.0.0.1", port=18743, access_log=False)
