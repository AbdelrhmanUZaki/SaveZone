from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel


class SavePathRequest(BaseModel):
    path: str


class SavePathResponse(BaseModel):
    status: str
    save_path: str | None = None
    message: str | None = None


import re
import yt_dlp
import uvicorn
import os
import sys
import urllib.parse
import subprocess
import uuid
import time
import imageio_ffmpeg
import asyncio

FFMPEG_PATH = imageio_ffmpeg.get_ffmpeg_exe()

app = FastAPI()

# Allow extension to call frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET"],
    allow_headers=["*"],
)


@app.get("/ping")
async def ping():
    return {"status": "ok", "mode": os.getenv("ENGINE_MODE", "manual")}


@app.get("/formats/{video_id}")
async def get_formats(video_id: str):
    """Returns all available formats (audio + video) for a given video ID."""
    if not re.match(r"^[a-zA-Z0-9_-]{11}$", video_id):
        raise HTTPException(status_code=400, detail="Invalid video ID format")

    ydl_opts = {
        "ffmpeg_location": FFMPEG_PATH,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "nocheckcertificate": True,
        "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:  # type: ignore[arg-type]
            url = f"https://www.youtube.com/watch?v={video_id}"
            info = ydl.extract_info(url, download=False)

            all_formats: list = info.get("formats") or []
            audio_formats: list = []
            video_formats: list = []

            # Codec preference helpers (lower index = higher preference)
            VIDEO_CODEC_PREF = ["av01", "vp9", "vp09", "avc1", "h264"]
            AUDIO_CODEC_PREF = ["opus", "vorbis", "mp4a", "aac"]

            def video_codec_rank(vcodec: str) -> int:
                v = (vcodec or "").lower()
                for i, pref in enumerate(VIDEO_CODEC_PREF):
                    if pref in v:
                        return i
                return 99

            def audio_codec_rank(acodec: str) -> int:
                a = (acodec or "").lower()
                for i, pref in enumerate(AUDIO_CODEC_PREF):
                    if pref in a:
                        return i
                return 99

            for f in all_formats:
                vcodec = f.get("vcodec")
                acodec = f.get("acodec")
                filesize = f.get("filesize") or f.get("filesize_approx")
                height = f.get("height")
                width = f.get("width")
                format_id = f.get("format_id")
                ext = f.get("ext")
                fps = round(f.get("fps") or 0)

                # Audio-only: no video codec, has audio codec
                if (vcodec == "none" or not vcodec) and (acodec != "none" and acodec):
                    audio_formats.append(
                        {
                            "format_id": format_id,
                            "ext": ext or "unknown",
                            "abr": round(f.get("abr", 0) or 0),
                            "filesize": filesize,
                            "acodec": acodec,
                            "codec_rank": audio_codec_rank(acodec),
                            "quality_label": f"{round(f.get('abr', 0) or 0)} kbps",
                        }
                    )

                # Video: has video codec and height dimension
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

            # Sort all: audio by bitrate desc, video by height desc then fps desc
            audio_formats = sorted(audio_formats, key=lambda x: x["abr"], reverse=True)
            video_formats = sorted(
                video_formats, key=lambda x: (x["height"], x["fps"] or 0), reverse=True
            )

            # ── Smart deduplication for "Simple" view ──────────────────────────
            def dedupe_audio(formats):
                """Keep best codec per bitrate tier (rounded to 32kbps buckets). Keep all including low."""
                seen: dict = {}  # bucket -> best entry
                for f in formats:
                    bucket = round(f["abr"] / 32) * 32
                    if (
                        bucket not in seen
                        or f["codec_rank"] < seen[bucket]["codec_rank"]
                    ):
                        seen[bucket] = f
                return sorted(seen.values(), key=lambda x: x["abr"], reverse=True)

            def dedupe_video(formats):
                """Keep best codec per height. Keep all resolutions including low."""
                seen: dict = {}  # height -> best entry
                for f in formats:
                    h = f["height"]
                    if h not in seen:
                        seen[h] = f
                    else:
                        existing = seen[h]
                        # Prefer: better codec > higher fps > larger filesize
                        if f["codec_rank"] < existing["codec_rank"]:
                            seen[h] = f
                        elif f["codec_rank"] == existing["codec_rank"] and (
                            f["fps"] or 0
                        ) > (existing["fps"] or 0):
                            seen[h] = f
                return sorted(seen.values(), key=lambda x: x["height"], reverse=True)

            audio_simple = dedupe_audio(audio_formats)
            video_simple = dedupe_video(video_formats)

            return {
                "title": info.get("title", "YouTube Video"),
                "audio_formats": audio_simple,
                "audio_formats_all": audio_formats,
                "video_formats": video_simple,
                "video_formats_all": video_formats,
            }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


import threading
import uuid
import time
import subprocess

ACTIVE_DOWNLOADS = {}
_downloads_lock = threading.Lock()


@app.get("/downloads/status")
async def get_downloads_status():
    """Returns the state of all ongoing and historical background downloads."""
    with _downloads_lock:
        active_list = []
        historical_keys = []

        # Categorize items
        for dl_id, dl in list(ACTIVE_DOWNLOADS.items()):
            if dl.get("state") in ["finished", "cancelled", "error"]:
                historical_keys.append((dl_id, dl.get("completedTime", 0)))
            active_list.append(dl.copy())

        # Prevent infinite memory buildup. Limit history to 20 items.
        if len(historical_keys) > 20:
            historical_keys.sort(key=lambda x: x[1])  # Sort by oldest
            excess = len(historical_keys) - 20
            keys_to_delete = historical_keys[:excess]
            for key, _ in keys_to_delete:
                del ACTIVE_DOWNLOADS[key]
                active_list = [d for d in active_list if d.get("id") != key]

    return {"downloads": active_list}


@app.get("/downloads/clear_history")
async def clear_download_history():
    """Wipes finished, cancelled, error, and already_exists states from memory."""
    with _downloads_lock:
        for dl_id, dl in list(ACTIVE_DOWNLOADS.items()):
            if dl.get("state") in ["finished", "cancelled", "error", "already_exists"]:
                del ACTIVE_DOWNLOADS[dl_id]
    return {"status": "success"}


@app.get("/reveal")
async def reveal_file(path: str):
    """Opens the file location in the system file explorer."""
    clean_path = urllib.parse.unquote(path)
    folder = os.path.dirname(clean_path)
    if os.name == "nt":
        os.startfile(folder)
    elif sys.platform == "darwin":
        subprocess.Popen(["open", folder])
    else:
        subprocess.Popen(["xdg-open", folder])
    return {"status": "ok"}


# Global settings storage
SAVE_PATH = os.path.expanduser("~/Downloads")


@app.get("/settings/save_path")
async def get_save_path():
    """Get the current save path setting."""
    return {"save_path": SAVE_PATH}


@app.post("/settings/save_path")
async def set_save_path(body: SavePathRequest):
    """Set the save path."""
    global SAVE_PATH
    import traceback

    path = body.path
    clean_path = path.strip()
    # Expand ~ to home directory
    clean_path = os.path.expanduser(clean_path)
    # Normalize path
    clean_path = os.path.normpath(clean_path)

    print(f"[SAVE_PATH] Received: '{path}' -> Expanded: '{clean_path}'")

    # Try to use the path as-is or create it
    if os.path.isdir(clean_path):
        SAVE_PATH = clean_path
        print(f"[SAVE_PATH] Using existing directory: {clean_path}")
        return {"status": "ok", "save_path": clean_path}
    else:
        # Try creating the directory
        try:
            print(f"[SAVE_PATH] Trying to create directory: {clean_path}")
            os.makedirs(clean_path, exist_ok=True)
            SAVE_PATH = clean_path
            print(f"[SAVE_PATH] Created and using: {clean_path}")
            return {"status": "ok", "save_path": clean_path}
        except Exception as e:
            print(f"[SAVE_PATH] Error: {e}")
            traceback.print_exc()
            return {"status": "error", "message": f"Invalid path: {str(e)}"}


@app.get("/check_file_exists")
async def check_file_exists(filename: str):
    """Check if a file already exists in save path."""
    if not filename:
        return {"exists": False}
    save_dir = SAVE_PATH
    final_path = os.path.join(save_dir, filename)
    exists = os.path.exists(final_path)
    if exists:
        base, ext = os.path.splitext(filename)
        counter = 1
        while True:
            new_name = f"{base}_old{counter}{ext}"
            if not os.path.exists(os.path.join(save_dir, new_name)):
                break
            counter += 1
        return {"exists": True, "new_filename": f"{base}_old{counter}{ext}"}
    return {"exists": False}


@app.get("/start_download/{video_id}")
async def start_download(
    video_id: str, format_id: str | None = None, filename: str | None = None
):
    """Starts a high-speed multi-threaded yt-dlp download straight to the Downloads folder."""
    print(
        f"[START] Received download request: video_id={video_id}, format_id={format_id}, filename={filename}"
    )

    if not re.match(r"^[a-zA-Z0-9_-]{11}$", video_id):
        raise HTTPException(status_code=400, detail="Invalid video ID format")

    dl_id = str(uuid.uuid4())
    save_dir = SAVE_PATH

    renamed_old = False
    renamed_path = None
    if filename:
        final_path = os.path.join(save_dir, filename)
        if os.path.exists(final_path):
            base, ext = os.path.splitext(filename)
            counter = 1
            while True:
                new_name = f"{base}_old{counter}{ext}"
                new_path = os.path.join(save_dir, new_name)
                if os.path.exists(new_path):
                    counter += 1
                    continue
                try:
                    os.rename(final_path, new_path)
                    renamed_old = True
                    renamed_path = new_path
                    break
                except OSError:
                    counter += 1
                    if counter > 100:
                        raise HTTPException(
                            status_code=500, detail="Could not find available filename"
                        )

    # Register the download in the global tracker tracker
    is_merged = "+" in format_id or "bestaudio" in format_id if format_id else False
    dl_entry = {
        "id": dl_id,
        "name": filename or f"YouTube_Video_{video_id}",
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
        "req_filename": filename,
        "is_merged": is_merged,
        "_stream_count": 1,
    }

    # If file already existed and was renamed, also create the old entry for history
    if renamed_old and renamed_path:
        old_dl_id = str(uuid.uuid4())
        with _downloads_lock:
            ACTIVE_DOWNLOADS[old_dl_id] = {
                "id": old_dl_id,
                "name": filename or f"YouTube_Video_{video_id}",
                "percent": 100,
                "received": os.path.getsize(renamed_path),
                "totalBytes": os.path.getsize(renamed_path),
                "speed": "System",
                "state": "already_exists",
                "startTime": time.time(),
                "completedTime": time.time(),
                "path": renamed_path,
                "req_video_id": video_id,
                "req_format_id": format_id,
                "req_filename": filename,
            }

    with _downloads_lock:
        ACTIVE_DOWNLOADS[dl_id] = dl_entry

    def my_hook(d):
        with _downloads_lock:
            if ACTIVE_DOWNLOADS[dl_id].get("action") in ["paused", "cancelled"]:
                raise ValueError("User Halted")

        if d["status"] == "downloading":
            total_bytes = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes", 0)
            percent = 0
            if total_bytes > 0:
                percent = round((downloaded / total_bytes) * 100, 1)

            # yt-dlp embeds UI ANSI color codes in strings. We strip them.
            raw_speed = d.get("_speed_str", "0 B/s")
            clean_speed = re.sub(
                r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])", "", raw_speed
            ).strip()

            # For merged downloads, show current stream in name
            with _downloads_lock:
                is_merged_check = ACTIVE_DOWNLOADS[dl_id].get("is_merged", False)
                if is_merged_check:
                    stream_num = ACTIVE_DOWNLOADS[dl_id].get("_stream_count", 1)
                    if stream_num == 1:
                        ACTIVE_DOWNLOADS[dl_id]["name"] = "1/3 Downloading video..."
                    elif stream_num == 2:
                        ACTIVE_DOWNLOADS[dl_id]["name"] = "2/3 Downloading audio..."

            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {
                        "percent": percent,
                        "received": downloaded,
                        "totalBytes": total_bytes,
                        "speed": clean_speed,
                        "state": "in_progress",
                        "tmpfilename": d.get("tmpfilename"),
                    }
                )

            # Update name after the update for merged downloads
            # (already handled above)

        elif d["status"] == "finished":
            # Get actual filename from yt-dlp with correct extension
            actual_filename = (
                os.path.basename(d.get("filename", "")) if d.get("filename") else ""
            )

            with _downloads_lock:
                is_merged = ACTIVE_DOWNLOADS[dl_id].get("is_merged", False)
                stream_num = ACTIVE_DOWNLOADS[dl_id].get("_stream_count", 1)

                # For merged downloads, show which stream is finishing
                if is_merged and actual_filename:
                    if stream_num == 1:
                        # Video done, waiting for audio
                        ACTIVE_DOWNLOADS[dl_id]["name"] = (
                            "Video done - waiting for audio..."
                        )
                        ACTIVE_DOWNLOADS[dl_id]["speed"] = "1/3 Complete"
                        ACTIVE_DOWNLOADS[dl_id]["_stream_count"] = stream_num + 1
                    else:
                        # Both done - show merging status
                        ACTIVE_DOWNLOADS[dl_id]["name"] = "3/3 Audio done - merging..."
                        # Give user 1 second to notice
                        import time as time_module

                        time_module.sleep(1)

                # Don't show 100% for individual streams - wait for merger or finalization
                total_bytes = ACTIVE_DOWNLOADS[dl_id].get("totalBytes") or 0
                downloaded = ACTIVE_DOWNLOADS[dl_id].get("received") or 0
                if total_bytes > 0:
                    percent = round((downloaded / total_bytes) * 100, 1)
                    ACTIVE_DOWNLOADS[dl_id]["percent"] = max(
                        percent, 99
                    )  # Cap at 99% until fully done
                ACTIVE_DOWNLOADS[dl_id]["speed"] = "Finalizing..."

        elif d["status"] == "error":
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"state": "error", "completedTime": time.time()}
                )

    def my_pp_hook(d):
        if d["status"] == "started":
            with _downloads_lock:
                if d.get("postprocessor") == "Merger":
                    ACTIVE_DOWNLOADS[dl_id].update({"speed": "🎬 Merging Video + Audio..."})
                else:
                    ACTIVE_DOWNLOADS[dl_id].update({"speed": "⚙️ Finalizing..."})

    def download_task():
        print(
            f"[DOWNLOAD] Starting download for video_id={video_id}, format={format_id}, filename={filename}"
        )

        fmt = format_id if format_id else "best"

        ydl_opts = {
            "ffmpeg_location": FFMPEG_PATH,
            "format": fmt,
            "outtmpl": os.path.join(save_dir, "%(title)s.%(ext)s"),
            "quiet": False,
            "no_warnings": True,
            "noplaylist": True,
            "nocheckcertificate": True,
            "progress_hooks": [my_hook],
            "postprocessor_hooks": [my_pp_hook],
            "merge_output_format": "mp4",
        }

        if filename:
            base, ext = os.path.splitext(filename)
            ydl_opts["outtmpl"] = os.path.join(save_dir, base + ".%(ext)s")

        print(f"[DOWNLOAD] URL: https://www.youtube.com/watch?v={video_id}")

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:  # type: ignore[arg-type]
                ydl.download([f"https://www.youtube.com/watch?v={video_id}"])

            with _downloads_lock:
                if ACTIVE_DOWNLOADS[dl_id].get("action") not in ["paused", "cancelled"]:
                    final_path = ACTIVE_DOWNLOADS[dl_id].get("path")
                    if not final_path:
                        final_path = os.path.join(
                            save_dir,
                            ACTIVE_DOWNLOADS[dl_id]["req_filename"] or f"{video_id}.mp4",
                        )
                        ACTIVE_DOWNLOADS[dl_id]["path"] = final_path

                    # Update actual file size on completion
                    final_size = (
                        os.path.getsize(final_path)
                        if final_path and os.path.exists(final_path)
                        else ACTIVE_DOWNLOADS[dl_id].get("totalBytes", 0)
                    )
                    # Show actual filename in history
                    final_name = (
                        filename or os.path.splitext(os.path.basename(final_path))[0]
                        if final_path
                        else (filename or video_id)
                    )
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {
                            "percent": 100,
                            "state": "finished",
                            "completedTime": time.time(),
                            "speed": "Done",
                            "totalBytes": final_size,
                            "name": final_name,
                        }
                    )

        except ValueError as e:
            if str(e) == "User Halted":
                pass  # Handled cleanly below
            else:
                with _downloads_lock:
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"state": "error", "error": str(e), "completedTime": time.time()}
                    )
        except Exception as e:
            with _downloads_lock:
                ACTIVE_DOWNLOADS[dl_id].update(
                    {"state": "error", "error": str(e), "completedTime": time.time()}
                )
        finally:
            with _downloads_lock:
                if ACTIVE_DOWNLOADS[dl_id].get("action") == "paused":
                    ACTIVE_DOWNLOADS[dl_id].update({"state": "paused", "speed": "Paused"})
                elif ACTIVE_DOWNLOADS[dl_id].get("action") == "cancelled":
                    ACTIVE_DOWNLOADS[dl_id].update(
                        {"state": "cancelled", "completedTime": time.time()}
                    )
                    # Optionally delete tmp
                    tmp = ACTIVE_DOWNLOADS[dl_id].get("tmpfilename")
                    if tmp and os.path.exists(tmp):
                        try:
                            os.remove(tmp)
                        except:
                            pass

    # Run the background thread (not daemon so it keeps process alive until done)
    threading.Thread(target=download_task).start()

    return {"status": "downloading", "download_id": dl_id, "renamed_old": renamed_old}


@app.get("/downloads/{dl_id}/pause")
async def pause_download(dl_id: str):
    with _downloads_lock:
        if dl_id in ACTIVE_DOWNLOADS and ACTIVE_DOWNLOADS[dl_id]["state"] == "in_progress":
            ACTIVE_DOWNLOADS[dl_id]["action"] = "paused"
            ACTIVE_DOWNLOADS[dl_id]["state"] = "paused"
            return {"status": "success"}
    raise HTTPException(status_code=400, detail="Invalid download or state")


@app.get("/downloads/{dl_id}/resume")
async def resume_download(dl_id: str):
    with _downloads_lock:
        if dl_id not in ACTIVE_DOWNLOADS or ACTIVE_DOWNLOADS[dl_id]["state"] not in [
            "paused",
            "error",
        ]:
            raise HTTPException(status_code=400, detail="Invalid download or state")
        
        dl = ACTIVE_DOWNLOADS[dl_id].copy()
        ACTIVE_DOWNLOADS[dl_id]["action"] = "running"
        ACTIVE_DOWNLOADS[dl_id]["state"] = "in_progress"
        
    save_dir = SAVE_PATH
    new_dl_id = dl_id

    def my_hook_resume(d):
        with _downloads_lock:
            if ACTIVE_DOWNLOADS[new_dl_id]["action"] in ["paused", "cancelled"]:
                raise ValueError("User Halted")

        if d["status"] == "downloading":
            total_bytes = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes", 0)
            if total_bytes > 0:
                percent = round((downloaded / total_bytes) * 100, 1)
            else:
                percent = 0

            raw_speed = d.get("_speed_str", "0 B/s")
            clean_speed = re.sub(
                r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])", "", raw_speed
            ).strip()
            with _downloads_lock:
                ACTIVE_DOWNLOADS[new_dl_id].update(
                    {
                        "percent": percent,
                        "received": downloaded,
                        "totalBytes": total_bytes,
                        "speed": clean_speed,
                        "state": "in_progress",
                        "tmpfilename": d.get("tmpfilename"),
                    }
                )
        elif d["status"] == "finished":
            with _downloads_lock:
                ACTIVE_DOWNLOADS[new_dl_id].update(
                    {"percent": 100, "speed": "Finalizing stream chunk..."}
                )
        elif d["status"] == "error":
            with _downloads_lock:
                ACTIVE_DOWNLOADS[new_dl_id].update(
                    {"state": "error", "completedTime": time.time()}
                )

    def my_pp_hook_resume(d):
        if d["status"] == "started":
            with _downloads_lock:
                if d.get("postprocessor") == "Merger":
                    ACTIVE_DOWNLOADS[new_dl_id].update(
                        {"speed": "Merging Audio & Video..."}
                    )
                else:
                    ACTIVE_DOWNLOADS[new_dl_id].update({"speed": "Post-processing..."})

    def download_task_resume():
        fmt = dl["req_format_id"] if dl["req_format_id"] else "best"
        ydl_opts = {
            "ffmpeg_location": FFMPEG_PATH,
            "format": fmt,
            "outtmpl": os.path.join(
                save_dir,
                dl["req_filename"] or f"YouTube_Video_{dl['req_video_id']}.%(ext)s",
            ),
            "quiet": True,
            "no_warnings": True,
            "noplaylist": True,
            "nocheckcertificate": True,
            "progress_hooks": [my_hook_resume],
            "postprocessor_hooks": [my_pp_hook_resume],
            "merge_output_format": "mp4",
        }
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:  # type: ignore[arg-type]
                ydl.download(
                    [f"https://www.youtube.com/watch?v={dl['req_video_id']}"]
                )

            with _downloads_lock:
                if ACTIVE_DOWNLOADS[dl_id].get("action") not in ["paused", "cancelled"]:
                    final_path = ACTIVE_DOWNLOADS[dl_id].get("path")
                    if not final_path:
                        final_path = os.path.join(
                            save_dir, dl["req_filename"] or f"{dl['req_video_id']}.mp4"
                        )
                        ACTIVE_DOWNLOADS[dl_id]["path"] = final_path

                    # Update actual file size on completion
                    final_size = (
                        os.path.getsize(final_path)
                        if final_path and os.path.exists(final_path)
                        else 0
                    )

                    ACTIVE_DOWNLOADS[dl_id].update(
                        {
                            "percent": 100,
                            "state": "finished",
                            "completedTime": time.time(),
                            "speed": "Done",
                            "totalBytes": final_size,
                        }
                    )
        except ValueError as e:
            if str(e) == "User Halted":
                pass
            else:
                with _downloads_lock:
                    ACTIVE_DOWNLOADS[new_dl_id].update({"state": "error"})
        except Exception as e:
            with _downloads_lock:
                ACTIVE_DOWNLOADS[new_dl_id].update(
                    {"state": "error", "error": str(e), "completedTime": time.time()}
                )
        finally:
            with _downloads_lock:
                if ACTIVE_DOWNLOADS[new_dl_id].get("action") == "paused":
                    ACTIVE_DOWNLOADS[new_dl_id].update(
                        {"state": "paused", "speed": "Paused"}
                    )
                elif ACTIVE_DOWNLOADS[new_dl_id].get("action") == "cancelled":
                    ACTIVE_DOWNLOADS[new_dl_id].update(
                        {"state": "cancelled", "completedTime": time.time()}
                    )
                    tmp = ACTIVE_DOWNLOADS[new_dl_id].get("tmpfilename")
                    if tmp and os.path.exists(tmp):
                        try:
                            os.remove(tmp)
                        except:
                            pass

    threading.Thread(target=download_task_resume, daemon=True).start()
    return {"status": "success"}


@app.get("/downloads/{dl_id}/cancel")
async def cancel_download(dl_id: str):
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
                except:
                    pass
    return {"status": "success"}


@app.get("/stream/{video_id}")
async def get_stream(video_id: str, format_id: str | None = None):
    """Uses yt-dlp to bypass YouTube signatures and extract the direct audio stream URL.
    Can request a specific format_id, defaults to best audio.
    """
    if not re.match(r"^[a-zA-Z0-9_-]{11}$", video_id):
        raise HTTPException(status_code=400, detail="Invalid video ID format")

    print(f"Processing request for video: {video_id} (preference: {format_id})")

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "nocheckcertificate": True,
        "user_agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:  # type: ignore[arg-type]
            url = f"https://www.youtube.com/watch?v={video_id}"
            info = ydl.extract_info(url, download=False)

            # Extract all available audio-only formats
            all_formats: list = info.get("formats") or []
            audio_formats: list = []
            for f in all_formats:
                vcodec = f.get("vcodec")
                acodec = f.get("acodec")
                if (vcodec == "none" or not vcodec) and (acodec != "none" and acodec):
                    audio_formats.append(
                        {
                            "format_id": f.get("format_id"),
                            "ext": f.get("ext"),
                            "abr": f.get("abr", 0) or f.get("tbr", 0),
                            "url": f.get("url"),
                        }
                    )

            # Sort by bitrate descending for the UI
            audio_formats = sorted(audio_formats, key=lambda x: x["abr"], reverse=True)
            print(f"Extraction successful: Found {len(audio_formats)} audio formats.")

            # Find specifically requested format or fallback to default
            chosen = None
            chosen = None
            if format_id and format_id != "null":
                # Check if it's a specific numeric ID
                chosen = next((f for f in audio_formats if f["format_id"] == format_id), None)
                
                # If not a specific ID, handle quality presets
                if not chosen:
                    if format_id == "bestaudio" or format_id == "high":
                        chosen = audio_formats[0] if audio_formats else None
                    elif format_id == "medium":
                        # Try to find something around 128kbps
                        chosen = next((f for f in audio_formats if (f.get("abr") or 0) <= 160), audio_formats[0] if audio_formats else None)
                    elif format_id == "low":
                        # Pick the lowest available
                        chosen = audio_formats[-1] if audio_formats else None

            # If no preference or requested format not found, use Best available quality
            if not chosen and audio_formats:
                chosen = audio_formats[0]  # Highest bitrate available

            if chosen:
                selected_url = chosen["url"]
                selected_format_id = chosen["format_id"]
                selected_bitrate = chosen["abr"]
            else:
                # Last resort fallback if absolutely no audio-only streams found
                selected_url = info.get("url")
                selected_format_id = info.get("format_id")
                selected_bitrate = info.get("abr") or 128

            return {
                "url": selected_url,
                "title": info.get("title", "YouTube Audio"),
                "artist": info.get("uploader", "YouTube"),
                "duration": info.get("duration", 0),
                "bitrate": selected_bitrate,
                "formats": audio_formats,
                "current_format_id": selected_format_id,
            }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


if __name__ == "__main__":
    print("Starting yt-dlp local extractor API on http://127.0.0.1:8000")
    print("Engine strictly silences HTTP access logs for clean terminal output.")
    uvicorn.run(app, host="127.0.0.1", port=8000, access_log=False)
