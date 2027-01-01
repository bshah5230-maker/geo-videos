# Flat 2D cartoon look from render passes (generic tool, no story content).
# Every part gets exactly two flat tones (its light colour and one clean shadow), smooth ink lines (thick on the
# outside, thin inside, none far away), and a soft painted background. Optional smear: the character's outline is
# stretched back to where it was a moment ago (one frame on a very fast move).
# Usage (per frame): flat2d.run(prefix, cfg, out_png[, smear_prefix])
import json, os, sys
import cv2, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ink2d as K

DEF = {'near': 0.05, 'far': 70.0, 'out_px': 2.6, 'in_px': 1.1, 'lines_far': [12.0, 20.0], 'paint_from': [16.0, 26.0],
       'shadow': [0.6, 0.62, 0.74], 'thr': 0.7, 'blur': 3.0, 'min_px': 40, 'ink': [26, 20, 38], 'ss': 3}

def _read(prefix, k, flag=cv2.IMREAD_COLOR):
    p = f'{prefix}.{k}.png'
    return cv2.imread(p, flag) if os.path.exists(p) else None

def flat_tones(beauty, ids, char, albedo, cfg):
    """two tones per part: the part's lit colour, and one clean shadow where it is darker than that."""
    img = beauty.astype(np.float32) / 255.0
    lum = cv2.GaussianBlur(cv2.cvtColor(beauty, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0, (0, 0), cfg['blur'])
    out = img.copy(); sh = np.array(cfg['shadow'], np.float32)
    labels, inv = np.unique(ids, return_inverse=True); inv = inv.reshape(ids.shape)
    alb = albedo.astype(np.float32) / 255.0 if albedo is not None else None
    for k, lab in enumerate(labels):
        if lab == 0: continue
        m = inv == k; n = int(m.sum())
        if n < 6: continue
        L = lum[m]; p60, p90 = np.percentile(L, 60), np.percentile(L, 90)
        hi = (L >= p60) & (L <= p90)           # the lit colour, without glowing spots (eyes, highlights)
        if hi.sum() < 3: hi = L >= p60
        light = img[m][hi].mean(0)
        if alb is not None:   # colour-locked parts: their authored colour exactly
            a = alb[m]; ok = a.sum(1) > 0.02
            if ok.mean() > 0.5: light = np.median(a[ok], 0)
        lit_l = float(L[hi].mean())
        s = (lum < lit_l * cfg['thr']) & m
        s = cv2.medianBlur(s.astype(np.uint8) * 255, 9) > 127
        s &= m
        # drop small shadow specks (texture, not light): keep only shadow shapes of a real size
        nc, lab, stt, _ = cv2.connectedComponentsWithStats(s.astype(np.uint8), connectivity=8)
        keep = np.zeros(nc, bool); keep[1:] = stt[1:, cv2.CC_STAT_AREA] >= cfg['min_px']
        s = keep[lab]
        col = np.where(s[..., None], light * sh, light)
        # painted markings inside one part (much brighter, different colour): they keep their own flat tone
        mk = m & (np.linalg.norm(img - light, axis=2) > 0.3) & (lum > lit_l * 1.15)
        if mk.sum() > 20:
            mcol = img[mk].mean(0) if mk.any() else light
            ms = mk & s
            col = np.where(mk[..., None], np.where(ms[..., None], mcol * sh, mcol), col)
        out[m] = col[m]
    # glowing details of the character (eyes, lights) stay exactly as rendered
    if char is not None and char.any():
        glow = char & (cv2.cvtColor(beauty, cv2.COLOR_RGB2GRAY) > 200)
        out[glow] = img[glow]
    return out

def painted(beauty):
    b = cv2.bilateralFilter(beauty, 9, 40, 9)
    b = cv2.edgePreservingFilter(b, flags=1, sigma_s=40, sigma_r=0.35)
    return cv2.GaussianBlur(b, (0, 0), 1.6).astype(np.float32) / 255.0

def line_alpha(mask, width, ss):
    """smooth, even ink from an edge mask: drawn at ss x size from the distance to the edge, then averaged down."""
    H, W = mask.shape
    big = cv2.resize(mask.astype(np.uint8), (W * ss, H * ss), interpolation=cv2.INTER_NEAREST)
    big = cv2.GaussianBlur(big.astype(np.float32), (0, 0), ss * 0.6) > 0.35      # rounds the pixel steps
    dist = cv2.distanceTransform((~big).astype(np.uint8), cv2.DIST_L2, 5)
    a = np.clip(width * ss / 2 - dist + 0.5, 0, 1)
    return cv2.resize(a, (W, H), interpolation=cv2.INTER_AREA)

def run(prefix, cfg, outp, smear=None):
    c = dict(DEF); c.update(cfg or {})
    beauty, ids, nrm, d = K.load(prefix)
    H, W = ids.shape
    z = c['near'] + d * (c['far'] - c['near'])
    chm = _read(prefix, 'char', cv2.IMREAD_GRAYSCALE); char = (chm > 127) if chm is not None else np.zeros((H, W), bool)
    al = _read(prefix, 'albedo'); albedo = cv2.cvtColor(al, cv2.COLOR_BGR2RGB) if al is not None else None
    flat = flat_tones(beauty, ids, char, albedo, c)
    # soft painted background: far things and the sky, no lines
    pb = painted(beauty)
    a0, a1 = c['paint_from']; wbg = np.clip((z - a0) / (a1 - a0), 0, 1)[..., None]
    img = flat * (1 - wbg) + pb * wbg
    # lines: outside (silhouettes, depth jumps) thick, inside (parts, creases) thin; none far away
    E, _ = K.edges(ids, nrm, d, c['near'], c['far'], c.get('crease', 9.0))   # no crease lines: parts and outlines only
    l0, l1 = c['lines_far']; fade = np.clip(1 - (z - l0) / (l1 - l0), 0, 1)
    # things drawn without ink (paint marks lying on a surface) get no outline where they meet that surface
    z0 = cv2.dilate((ids == 0).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    gz = np.maximum(np.abs(np.diff(z, axis=0, append=z[-1:])), np.abs(np.diff(z, axis=1, append=z[:, -1:]))) / np.maximum(z, 0.1)
    E[z0 & (gz < 0.03) & (d < 0.999)] = 0
    outer = E >= 0.84; inner = (E > 0) & ~outer
    cb = cv2.morphologyEx(char.astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0   # the character's outline
    if smear is not None:
        cp = _read(smear, 'char', cv2.IMREAD_GRAYSCALE)
        if cp is not None:
            prev = cp > 127; trail = prev & ~char
            if trail.any() and char.any():
                # the stretched shape takes the colour of the nearest part of the character now
                _, lab = cv2.distanceTransformWithLabels((~char).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
                ys, xs = np.nonzero(char); idx = np.zeros(lab.max() + 1, np.int64)
                flat_char_lab = lab[ys, xs]; idx[flat_char_lab] = np.arange(len(ys))
                ty, tx = np.nonzero(trail); src = idx[lab[ty, tx]]
                img[ty, tx] = img[ys[src], xs[src]]
                u = char | prev
                cb = cv2.morphologyEx(u.astype(np.uint8), cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) > 0
                inner &= ~trail; outer &= ~trail
    A = np.maximum(line_alpha(outer | cb, c['out_px'], c['ss']) * fade, line_alpha(inner, c['in_px'], c['ss']) * fade * 0.95)
    A = np.maximum(A, line_alpha(cb, c['out_px'] * 1.15, c['ss']))
    ink = np.array(c['ink'], np.float32) / 255.0
    img = img * (1 - A[..., None]) + ink * A[..., None]
    out = (np.clip(img, 0, 1) * 255).astype(np.uint8)
    cv2.imwrite(outp, cv2.cvtColor(out, cv2.COLOR_RGB2BGR))
    return outp

if __name__ == '__main__':
    run(sys.argv[1], json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}, sys.argv[3] if len(sys.argv) > 3 else 'flat.png')
