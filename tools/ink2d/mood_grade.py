# Per-shot mood grade (generic tool, no story content): brings a shot's average brightness to a target (0-255)
# with one linear gain for the whole shot (so nothing pumps inside a shot), a black point, a soft shoulder near
# white, a slight warm balance and a little less saturation. Edits the frames in place.
# Colour lock: where the render left an albedo pass (DIR_work/fr_NNNN/f.albedo.png: the flat authored colour of the
# colour-locked character), the graded pixels keep that colour's hue and saturation; light and shade only scale it,
# capped so a bright light can warm it a little but never bleach it. A colour check is printed and saved (DIR/colour.json).
# Usage: python3 mood_grade.py --dir DIR --frames a-b --mood 86     (frames are DIR/f_%04d.png)
import argparse, json, os, cv2, numpy as np

LUMW = np.array([0.0722, 0.7152, 0.2126], np.float32)   # B, G, R

def colour_lock(o, alb, floor=0.0, tintk=1.0):   # floor: the locked colour never drops below this share of its own brightness (no grey shade on a pale colour)
    a = alb.astype(np.float32) / 255.0; f = o.astype(np.float32) / 255.0
    m = (a.max(2) > 0.03).astype(np.uint8)
    if not m.any(): return o, None
    m = cv2.erode(m, np.ones((3, 3), np.uint8)); w = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.8)[..., None]
    la = (a * LUMW).sum(2, keepdims=True) + 1e-4; lf = (f * LUMW).sum(2, keepdims=True)
    s = lf / la
    # light and shade scale the authored colour with a soft shoulder (soft shadows and warm highlights stay,
    # but a hot light can't burn it to white); the light's own colour is kept as a warm cast
    am = a.max(2, keepdims=True) + 1e-4
    v = am * s; k0, top = 0.5, 0.94
    vk = np.where(v < k0, v, k0 + (top - k0) * (1 - np.exp(-(v - k0) / (top - k0))))
    sc = np.maximum(vk / am, floor)
    tint = f / np.maximum(lf, 1e-4) * la                             # the light's colour cast at the albedo's brightness
    sat_a = (am - a.min(2, keepdims=True)) / am                      # pale parts (the pearl) take more of the warm light
    tw = (0.25 + 0.25 * (1 - np.clip(sat_a * 2, 0, 1))) * tintk   # tintk < 1: less of the light's colour on the locked colours
    lock = (a * (1 - tw) + tint * tw) * sc
    out = f * (1 - w) + np.clip(lock, 0, 1) * w
    return (np.clip(out, 0, 1) * 255).astype(np.uint8), (m > 0)

def colour_stats(img, alb, m):
    if m is None or m.sum() < 50: return None
    ha = cv2.cvtColor(alb, cv2.COLOR_BGR2HSV_FULL).astype(np.float32); hf = cv2.cvtColor(img, cv2.COLOR_BGR2HSV_FULL).astype(np.float32)
    sat = (ha[..., 1] > 70) & m & (hf[..., 2] > 40)
    dh = np.abs(((hf[..., 0] - ha[..., 0]) + 128) % 256 - 128) * 360 / 256
    hue_err = float(np.median(dh[sat])) if sat.sum() > 20 else 0.0
    bleach = m & (((ha[..., 1] > 70) & (hf[..., 1] < ha[..., 1] * 0.5) & (hf[..., 2] > 150)) | (hf[..., 2] > 247))
    return {'px': int(m.sum()), 'hue_err_deg': round(hue_err, 1), 'bleached_pct': round(100 * float(bleach.sum()) / float(m.sum()), 2)}

def lut_for(g, neutral=False):
    x = np.arange(256, dtype=np.float32); out = []
    for w in ((1.0, 1.0, 1.0) if neutral else (0.96, 1.0, 1.02)):   # B, G, R (neutral: no warm cast, for daylight)
        y = np.clip((x - 8) / 247.0, 0, None) * 255 * g * w
        y = np.where(y > 200, 200 + np.maximum(y - 200, 0) / (1 + np.maximum(y - 200, 0) / 80), y)
        out.append(np.clip(y, 0, 255).astype(np.uint8))
    return out

SATL = np.clip(np.arange(256) * 0.86, 0, 255).astype(np.uint8)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--dir'); ap.add_argument('--frames'); ap.add_argument('--mood', type=str); ap.add_argument('--lockfloor', type=float, default=0.0); ap.add_argument('--locktint', type=float, default=1.0)   # target mean brightness; 'N,neutral' = daylight: no warm cast, no desaturation
    a = ap.parse_args(); mp = str(a.mood).split(','); FIX = mp[0].startswith('='); a.mood = float(mp[0].lstrip('=')); NEU = 'neutral' in mp[1:]; f0, f1 = (int(v) for v in a.frames.split('-'))   # '=G': a fixed gain G (the same for every part of a long shot)
    paths = [f'{a.dir}/f_{f:04d}.png' for f in range(f0, f1 + 1)]
    sample = np.vstack([cv2.resize(cv2.imread(p), (480, 270), interpolation=cv2.INTER_AREA) for p in paths[::4]])
    lo, hi = 0.5, 3.0
    for _ in range(0 if FIX else 25):
        g = (lo + hi) / 2; ls = lut_for(g, NEU)
        m = cv2.cvtColor(cv2.merge([cv2.LUT(c, l) for c, l in zip(cv2.split(sample), ls)]), cv2.COLOR_BGR2GRAY).mean()
        lo, hi = (g, hi) if m < a.mood else (lo, g)
    if FIX: g = a.mood; m = -1.0
    ls = lut_for(g, NEU)
    rep = {}
    for f, p in zip(range(f0, f1 + 1), paths):
        o = cv2.merge([cv2.LUT(c, l) for c, l in zip(cv2.split(cv2.imread(p)), ls)])
        hsv = cv2.cvtColor(o, cv2.COLOR_BGR2HSV); hsv[..., 1] = cv2.LUT(hsv[..., 1], SATL) if not NEU else hsv[..., 1]
        o = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
        ap = f"{a.dir.rstrip('/')}_work/fr_{f:04d}/f.albedo.png"
        if os.path.exists(ap):
            alb = cv2.imread(ap)
            if alb.shape[:2] != o.shape[:2]: alb = cv2.resize(alb, (o.shape[1], o.shape[0]), interpolation=cv2.INTER_NEAREST)
            o, mk = colour_lock(o, alb, a.lockfloor, a.locktint); st = colour_stats(o, alb, mk)
            if st: rep[f] = st
        cv2.imwrite(p, o)
    print(f'gain {g:.2f} mean {m:.1f}')
    if rep:
        worst = max(rep.values(), key=lambda r: (r['bleached_pct'], r['hue_err_deg']))
        ok = all(r['hue_err_deg'] <= 12 and r['bleached_pct'] <= 2.0 for r in rep.values())
        json.dump({'ok': ok, 'frames': rep}, open(f'{a.dir}/colour.json', 'w'))
        print(f"colour check: {'PASS' if ok else 'FAIL'} worst hue {worst['hue_err_deg']} deg, bleached {worst['bleached_pct']}%")

if __name__ == '__main__':
    main()
