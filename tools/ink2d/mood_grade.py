# Per-shot mood grade (generic tool, no story content): brings a shot's average brightness to a target (0-255)
# with one linear gain for the whole shot (so nothing pumps inside a shot), a black point, a soft shoulder near
# white, a slight warm balance and a little less saturation. Edits the frames in place.
# Usage: python3 mood_grade.py --dir DIR --frames a-b --mood 86     (frames are DIR/f_%04d.png)
import argparse, cv2, numpy as np

def lut_for(g):
    x = np.arange(256, dtype=np.float32); out = []
    for w in (0.96, 1.0, 1.02):   # B, G, R
        y = np.clip((x - 8) / 247.0, 0, None) * 255 * g * w
        y = np.where(y > 200, 200 + np.maximum(y - 200, 0) / (1 + np.maximum(y - 200, 0) / 80), y)
        out.append(np.clip(y, 0, 255).astype(np.uint8))
    return out

SATL = np.clip(np.arange(256) * 0.86, 0, 255).astype(np.uint8)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dir'); ap.add_argument('--frames'); ap.add_argument('--mood', type=float)
    a = ap.parse_args(); f0, f1 = (int(v) for v in a.frames.split('-'))
    paths = [f'{a.dir}/f_{f:04d}.png' for f in range(f0, f1 + 1)]
    sample = np.vstack([cv2.resize(cv2.imread(p), (480, 270), interpolation=cv2.INTER_AREA) for p in paths[::4]])
    lo, hi = 0.5, 3.0
    for _ in range(25):
        g = (lo + hi) / 2; ls = lut_for(g)
        m = cv2.cvtColor(cv2.merge([cv2.LUT(c, l) for c, l in zip(cv2.split(sample), ls)]), cv2.COLOR_BGR2GRAY).mean()
        lo, hi = (g, hi) if m < a.mood else (lo, g)
    ls = lut_for(g)
    for p in paths:
        o = cv2.merge([cv2.LUT(c, l) for c, l in zip(cv2.split(cv2.imread(p)), ls)])
        hsv = cv2.cvtColor(o, cv2.COLOR_BGR2HSV); hsv[..., 1] = cv2.LUT(hsv[..., 1], SATL)
        cv2.imwrite(p, cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR))
    print(f'gain {g:.2f} mean {m:.1f}')

if __name__ == '__main__':
    main()
