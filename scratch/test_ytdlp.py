import yt_dlp
import sys

def test_extraction(video_id):
    ydl_opts = {
        'format': 'bestaudio/best',
        'quiet': False,
        'nocheckcertificate': True,
    }
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            url = f"https://www.youtube.com/watch?v={video_id}"
            print(f"Testing extraction for {url}...")
            info = ydl.extract_info(url, download=False)
            print(f"SUCCESS: Found URL starting with {info['url'][:50]}...")
            
            audio_formats = []
            for f in info.get("formats", []):
                vcodec = f.get("vcodec")
                acodec = f.get("acodec")
                if vcodec == "none" and acodec != "none":
                    audio_formats.append(f)
            
            print(f"Found {len(audio_formats)} audio-only formats.")
            for f in audio_formats[:3]:
                print(f" - ID: {f.get('format_id')}, ABR: {f.get('abr')}, Ext: {f.get('ext')}")
            
            return True
    except Exception as e:
        print(f"FAILURE: {str(e)}")
        return False

if __name__ == "__main__":
    test_id = "dQw4w9WgXcQ" # Never gonna give you up
    test_extraction(test_id)
