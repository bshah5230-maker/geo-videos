# Pacing check (generic tool, no story content): measures picture movement and sound level every half second
# and lists every stretch longer than 1 s where the picture is (almost) still, the sound is (almost) silent, or both.
# Usage: python3 pacing_check.py video.mp4 [--out report.json]
import argparse, json, subprocess
import cv2, numpy as np

def movement(path, win=0.5, size=(160, 90)):
    cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS) or 24
    prev, diffs = None, []
    while True:
        ok, f = cap.read()
        if not ok: break
        g = cv2.cvtColor(cv2.resize(f, size, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY).astype(np.int16)
        diffs.append(0.0 if prev is None else float(np.abs(g - prev).mean())); prev = g
    per = int(round(fps * win)); out = []
    for i in range(0, len(diffs), per):
        w = diffs[i:i + per]
        out.append(max(w) if w else 0.0)       # the biggest change in the window (12 fps drawings repeat every other frame)
    return out, len(diffs) / fps

def loudness(path, win=0.5, sr=16000):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 's16le', '-'], capture_output=True).stdout
    x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
    n = int(sr * win); out = []
    for i in range(0, len(x), n):
        w = x[i:i + n]; out.append(float(20 * np.log10(np.sqrt(np.mean(w * w)) + 1e-9)) if len(w) else -120.0)
    return out

def stretches(flags, win=0.5, min_s=1.0):
    res, start = [], None
    for i, f in enumerate(flags + [False]):
        if f and start is None: start = i
        if not f and start is not None:
            if (i - start) * win > min_s: res.append([round(start * win, 1), round(i * win, 1)])
            start = None
    return res

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('video'); ap.add_argument('--out'); ap.add_argument('--still', type=float, default=1.0); ap.add_argument('--quiet', type=float, default=-42.0)
    A = ap.parse_args()
    mv, dur = movement(A.video); ld = loudness(A.video)
    n = min(len(mv), len(ld)); mv, ld = mv[:n], ld[:n]
    rep = {'duration_s': round(dur, 2), 'window_s': 0.5,
           'still_picture': stretches([m < A.still for m in mv]), 'quiet_sound': stretches([l < A.quiet for l in ld]),
           'still_and_quiet': stretches([m < A.still and l < A.quiet for m, l in zip(mv, ld)]),
           'per_half_second': [{'t': round(i * 0.5, 1), 'move': round(m, 2), 'db': round(l, 1)} for i, (m, l) in enumerate(zip(mv, ld))]}
    if A.out: json.dump(rep, open(A.out, 'w'), indent=1)
    print(json.dumps({k: v for k, v in rep.items() if k != 'per_half_second'}, indent=1))
