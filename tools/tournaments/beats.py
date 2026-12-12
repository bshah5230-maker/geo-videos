"""Analyse a music file with librosa and write beats.json (tempo, beat and bar times).

    python3 tools/tournaments/beats.py <music.wav> <beats.json>
"""
import json
import sys

import librosa
import numpy as np

src, out = sys.argv[1], sys.argv[2]
y, sr = librosa.load(src, sr=22050, mono=True)
tempo, frames = librosa.beat.beat_track(y=y, sr=sr)
times = librosa.frames_to_time(frames, sr=sr)
onset_env = librosa.onset.onset_strength(y=y, sr=sr)
strength = onset_env[np.minimum(frames, len(onset_env) - 1)]
tempo = float(np.atleast_1d(tempo)[0])
data = {
    'source': src,
    'tempo': round(tempo, 2),
    'beats': [round(float(t), 3) for t in times],
    'bars': [round(float(t), 3) for t in times[::4]],
    'strength': [round(float(s), 3) for s in strength],
    'duration': round(float(len(y) / sr), 3),
}
with open(out, 'w') as fh:
    json.dump(data, fh)
print(f'beats: tempo {data["tempo"]} bpm, {len(times)} beats over {data["duration"]} s')
