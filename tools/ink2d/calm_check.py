# Calm check (generic tool): in a calm stretch a character must not shake. Renders the frames tiny with the contact
# probe, reads the head, belt and hands, and reports frame-to-frame jerk (second difference of position) and how much
# the head direction (belt -> head) turns per frame. Fails if the head turns more than --max-deg in any frame or the
# head/hand jerk is above --max-mm.
# Usage: python3 calm_check.py --bundle B --props shot.json --frames a-b [--max-deg 0.6] [--max-mm 4] [--work DIR]
import argparse, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from anchor_track import track
import numpy as np

def calm(anch, max_deg, max_mm):
    fs = sorted(anch, key=int)
    if len(fs) < 3: return {'ok': False, 'why': 'too few frames'}
    H = np.array([anch[f]['head'] for f in fs]); B = np.array([anch[f]['belt'] for f in fs])
    d = H - B; d /= np.linalg.norm(d, axis=1, keepdims=True)
    turn = np.degrees(np.arccos(np.clip((d[1:] * d[:-1]).sum(1), -1, 1)))
    jerk = {nm: np.linalg.norm(np.diff(np.array([anch[f][nm] for f in fs]), 2, axis=0), axis=1) * 1000 for nm in ('head', 'handL', 'handR')}
    # a turn is "shaking" when it reverses direction (back and forth), not a steady head turn
    rev = 0
    for k in range(1, len(d) - 1):
        a, b = d[k] - d[k - 1], d[k + 1] - d[k]
        if np.linalg.norm(a) > 1e-4 and np.linalg.norm(b) > 1e-4 and np.dot(a, b) < 0: rev += 1
    out = {'frames': len(fs), 'head_turn_max_deg': round(float(turn.max()), 2), 'head_turn_reversals': rev,
           **{f'{k}_jerk_max_mm': round(float(v.max()), 1) for k, v in jerk.items()}}
    out['ok'] = bool(turn.max() <= max_deg and max(v.max() for v in jerk.values()) <= max_mm)
    return out

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--bundle'); ap.add_argument('--props'); ap.add_argument('--frames'); ap.add_argument('--work', default='/tmp/calm_work')
    ap.add_argument('--max-deg', type=float, default=0.6); ap.add_argument('--max-mm', type=float, default=4.0); ap.add_argument('--out')
    a = ap.parse_args()
    r = calm(track(a.bundle, json.load(open(a.props)), a.frames, a.work), a.max_deg, a.max_mm)
    if a.out: json.dump(r, open(a.out, 'w'))
    print(json.dumps(r))
