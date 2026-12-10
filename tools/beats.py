"""18 — librosa: find the beats in a music file so cuts can land on the beat.

Usage: python tools/beats.py music.mp3 out/beats.json
"""
import json, sys
import librosa

path, out = sys.argv[1], sys.argv[2]
y, sr = librosa.load(path, sr=22050, mono=True)
tempo, frames = librosa.beat.beat_track(y=y, sr=sr)
times = librosa.frames_to_time(frames, sr=sr).round(3).tolist()
bpm = float(tempo[0] if hasattr(tempo, "__len__") else tempo)
json.dump({"bpm": round(bpm, 1), "beats": times}, open(out, "w"))
print(f"bpm={bpm:.1f} beats={len(times)}")
