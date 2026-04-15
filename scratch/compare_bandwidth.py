import yt_dlp
import sys

def compare_formats(video_id):
    url = f"https://www.youtube.com/watch?v={video_id}"
    ydl_opts = {
        'quiet': True,
        'no_warnings': True,
        'nocheckcertificate': True,
    }
    
    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)
        formats = info.get('formats', [])
        
        # 1. Best Audio (what the extension uses)
        best_audio = next((f for f in formats if f.get('format_id') == '251'), None)
        if not best_audio:
            best_audio = next((f for f in formats if f.get('acodec') != 'none' and f.get('vcodec') == 'none'), None)
            
        # 2. 144p Video Only
        v144 = next((f for f in formats if f.get('format_id') == '160'), None)
        
        # 3. Medium Audio (what YT uses with video usually)
        a128 = next((f for f in formats if f.get('format_id') == '140'), None)

        print(f"\n--- Bandwidth Comparison for: {info.get('title')} ---")
        
        if v144 and a128:
            combined_144_tbr = (v144.get('tbr', 0) or 0) + (a128.get('tbr', 0) or 0)
            print(f"1. YouTube at 144p (Video + Audio):")
            print(f"   - Video (160): {v144.get('tbr')} kbps")
            print(f"   - Audio (140): {a128.get('tbr')} kbps")
            print(f"   - Total: ~{combined_144_tbr:.1f} kbps")
            print(f"   - Approx consumption: {(combined_144_tbr * 60 / 8 / 1024):.2f} MB per minute")

        if best_audio:
            audio_tbr = best_audio.get('tbr', 0) or 0
            print(f"\n2. Extension (Audio Only - Best):")
            print(f"   - Audio (251): {audio_tbr} kbps")
            print(f"   - Total: ~{audio_tbr:.1f} kbps")
            print(f"   - Approx consumption: {(audio_tbr * 60 / 8 / 1024):.2f} MB per minute")
            
            if v144 and a128:
                savings = (1 - (audio_tbr / combined_144_tbr)) * 100
                print(f"\n>>> SAVINGS: {savings:.1f}% compared to 144p")

if __name__ == "__main__":
    video_id = sys.argv[1] if len(sys.argv) > 1 else "pS4RQ7n7zMs"
    compare_formats(video_id)
