# Hand-drawn ink lines from render passes (generic tool, no story content).
# Reads <prefix>.beauty/id/normal/depth.png, finds silhouette, part and crease edges, traces them into
# strokes and draws each stroke like a brush: thick-thin pressure, tapered ends, small gaps, overshoots
# at the ends, thinner on the lit side. Then finishing: depth haze, light rays, depth of field, dust, grain.
import json, math, sys
import cv2, numpy as np

def load(prefix):
    rd = lambda k: cv2.cvtColor(cv2.imread(f'{prefix}.{k}.png', cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB)
    beauty, idc, nrm, dep = rd('beauty'), rd('id'), rd('normal'), rd('depth')
    ids = (idc[..., 0].astype(np.uint32) << 16) | (idc[..., 1].astype(np.uint32) << 8) | idc[..., 2].astype(np.uint32)
    d = (dep[..., 0].astype(np.float32) + dep[..., 1].astype(np.float32) / 255.0 + dep[..., 2].astype(np.float32) / 65025.0) / 255.0
    sky = dep.sum(2) == 0
    d[sky] = 1.0
    return beauty, ids, nrm.astype(np.float32), d

def edges(ids, nrm, d, near, far, crease=0.33):
    """Edge pixels (on the nearer side) and a weight: silhouettes heavy, part joins medium, creases light."""
    H, W = ids.shape
    z = near + d * (far - near)
    E = np.zeros((H, W), np.float32)
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        b = (slice(dy, H), slice(dx if dx > 0 else 0, W + dx if dx < 0 else W))
        a = (slice(0, H - dy), slice(0 if dx >= 0 else -dx, W - dx if dx > 0 else W))
        za, zb = z[a], z[b]
        ida, idb = ids[a], ids[b]
        jump = np.abs(za - zb) / np.minimum(za, zb)
        diffid = ida != idb
        off = (ida == 0) & (idb == 0)   # both pixels belong to ink-off things (soft volumes, sky): no line between them
        nd = np.linalg.norm(nrm[a] - nrm[b], axis=2) / 255.0
        w = np.where(diffid, np.where(jump > 0.06, 1.0, 0.6), 0.0)
        w = np.maximum(w, np.where(~diffid & (jump > 0.12), 0.85, 0.0))
        w = np.maximum(w, np.where(~diffid & (nd > crease), 0.38, 0.0))
        w = np.where(off, 0.0, w)
        # put the line on the nearer pixel
        na = za <= zb
        Ea = np.where(na, w, 0); Eb = np.where(~na, w, 0)
        E[a] = np.maximum(E[a], Ea); E[b] = np.maximum(E[b], Eb)
    near_scale = np.clip(3.2 / np.maximum(z, 0.3), 0.5, 1.6)
    return E, near_scale

def trace(skel):
    """Skeleton pixels -> ordered chains, split at junctions."""
    ys, xs = np.nonzero(skel)
    S = set(zip(ys.tolist(), xs.tolist()))
    N8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
    nb = lambda p: [(p[0] + a, p[1] + b) for a, b in N8 if (p[0] + a, p[1] + b) in S]
    # junctions by crossing number (staircase corners of a thin line are not junctions)
    ring = [(-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1)]
    def cross(p):
        v = [((p[0] + a, p[1] + b) in S) for a, b in ring]
        return sum(1 for i in range(8) if v[i] and not v[(i + 1) % 8])
    deg = {}
    for p in S:
        c = cross(p); k = len(nb(p))
        deg[p] = 1 if k == 1 else (3 if c >= 3 else 2)
    used, chains = set(), []
    def walk(start):
        ch, prev = [start], None
        while True:
            cur = ch[-1]
            cand = [q for q in nb(cur) if q not in used]
            if not cand: break
            if prev is not None:
                dy, dx = cur[0] - prev[0], cur[1] - prev[1]
                cand.sort(key=lambda q: -((q[0] - cur[0]) * dy + (q[1] - cur[1]) * dx))
            q = cand[0]; used.add(q); ch.append(q); prev = cur
            if deg[q] > 2: break
        return ch
    order = [p for p in S if deg[p] == 1] + [p for p in S if deg[p] > 2] + sorted(S)
    for p in order:
        if p in used and deg[p] <= 2: continue
        used.add(p)
        while any(q not in used for q in nb(p)):
            ch = walk(p)
            if len(ch) > 1: chains.append(ch)
    return link(chains)

def link(chains, dist=2.5, maxang=0.8):
    """Join chains whose ends touch and continue in the same direction (one stroke of the hand).
    One pass over a grid of chain ends that is updated as chains join (no rebuild after every join)."""
    ch = [np.array([[c[1], c[0]] for c in x], np.float32) for x in chains if len(x) > 1]
    def key(q): return (int(q[0]) >> 2, int(q[1]) >> 2)
    alive = [True] * len(ch)
    grid = {}
    def put(i, e):
        q = ch[i][0] if e == 0 else ch[i][-1]; grid.setdefault(key(q), set()).add((i, e))
    def drop(i, e):
        q = ch[i][0] if e == 0 else ch[i][-1]; grid.get(key(q), set()).discard((i, e))
    for i in range(len(ch)): put(i, 0); put(i, 1)
    for i in range(len(ch)):
        while alive[i] and len(ch[i]) >= 3:
            c = ch[i]; q = c[-1]; dq = c[-1] - c[max(0, len(c) - 5)]; dq = dq / (np.linalg.norm(dq) + 1e-6)
            kx, ky = key(q); best = None
            for gx in (-1, 0, 1):
                for gy in (-1, 0, 1):
                    for j, e in grid.get((kx + gx, ky + gy), ()):
                        if j == i or not alive[j]: continue
                        o = ch[j] if e == 0 else ch[j][::-1]
                        if len(o) < 3 or abs(o[0][0] - q[0]) > dist or abs(o[0][1] - q[1]) > dist or np.linalg.norm(o[0] - q) > dist: continue
                        do = o[min(4, len(o) - 1)] - o[0]; do = do / (np.linalg.norm(do) + 1e-6)
                        if float(dq @ do) > math.cos(maxang):
                            best = (j, o); break
                    if best: break
                if best: break
            if not best: break
            j, o = best
            drop(i, 1); drop(j, 0); drop(j, 1)
            ch[i] = np.vstack([c, o]); alive[j] = False; put(i, 1)
    return [[(int(p[1]), int(p[0])) for p in c] for i, c in enumerate(ch) if alive[i]]

def smooth(pts, k=5):
    if len(pts) < k: return pts
    ker = np.ones(k) / k
    xs = np.convolve(np.pad(pts[:, 0], k // 2, mode='edge'), ker, 'valid')
    ys = np.convolve(np.pad(pts[:, 1], k // 2, mode='edge'), ker, 'valid')
    return np.stack([xs, ys], 1)

def resample(pts, step=2.0):
    seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
    L = np.concatenate([[0], np.cumsum(seg)])
    if L[-1] < step: return pts
    t = np.arange(0, L[-1], step)
    return np.stack([np.interp(t, L, pts[:, 0]), np.interp(t, L, pts[:, 1])], 1)

def strokes(chains, Wt, scale, lum, st, rng):
    """Chains -> brush strokes (list of (points, widths))."""
    H, W = Wt.shape
    out = []
    for ch in chains:
        if len(ch) < st.get('minlen', 6): continue
        p = np.array([[c[1], c[0]] for c in ch], np.float32)
        p = resample(smooth(p, 5), 1.5)
        if len(p) < 4: continue
        xi = np.clip(p[:, 0].round().astype(int), 0, W - 1); yi = np.clip(p[:, 1].round().astype(int), 0, H - 1)
        w0 = cv2.dilate(Wt, np.ones((3, 3)))[yi, xi] * scale[yi, xi]
        # tangent / normal and light side: thinner where the far side of the line is lit
        tg = np.gradient(p, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True) + 1e-6
        nm = np.stack([-tg[:, 1], tg[:, 0]], 1)
        def lum_at(q):
            qx = np.clip(q[:, 0].round().astype(int), 0, W - 1); qy = np.clip(q[:, 1].round().astype(int), 0, H - 1)
            return lum[qy, qx]
        side = np.abs(lum_at(p + nm * 4) - lum_at(p - nm * 4))
        bright = np.maximum(lum_at(p + nm * 4), lum_at(p - nm * 4))
        litk = np.where(bright > 0.75, st.get('lit', 0.7), 1.0) * (1 + 0.25 * np.clip(side * 2, 0, 1))
        # corners: break strokes where the line turns sharply
        ang = np.zeros(len(p))
        if len(p) > 6:
            a = np.arctan2(tg[:, 1], tg[:, 0]); da = np.abs(np.angle(np.exp(1j * (a[3:] - a[:-3]))))
            ang[2:-1] = da
        i = 0; n = len(p)
        stable = st.get('stable', False)
        while i < n - 2:
            L = 1e9 if stable else rng.uniform(*st['len'])
            j = i; acc = 0.0
            while j < n - 1 and acc < L:
                acc += 1.5; j += 1
                if ang[j] > 1.0 and acc > 6: break
            seg = p[i:j + 1].copy(); w = (w0[i:j + 1] * litk[i:j + 1]).copy()
            if len(seg) >= 3:
                # overshoot at the ends (hand carries past the corner), sometimes stop short
                for end in (0, 1):
                    if stable or rng.random() < st['over_p']:
                        o = (st['over'][0] + st['over'][1]) * 0.35 if stable else rng.uniform(*st['over']) * float(np.median(w)) ** 0.3
                        if end == 0:
                            d = seg[0] - seg[min(3, len(seg) - 1)]; d /= np.linalg.norm(d) + 1e-6
                            ext = seg[0] + d * np.linspace(o, 1.5, max(2, int(o / 1.5)))[:, None]
                            seg = np.vstack([ext, seg]); w = np.concatenate([np.full(len(ext), w[0]), w])
                        else:
                            d = seg[-1] - seg[max(-4, -len(seg))]; d /= np.linalg.norm(d) + 1e-6
                            ext = seg[-1] + d * np.linspace(1.5, o, max(2, int(o / 1.5)))[:, None]
                            seg = np.vstack([seg, ext]); w = np.concatenate([w, np.full(len(ext), w[-1])])
                # jitter (a hand is not a ruler)
                m = len(seg)
                if stable:
                    # a slow hand wobble tied to where the line is on screen: lines move smoothly, never jump
                    ox, oy = st.get('_off', (0, 0)); gx_, gy_ = seg[:, 0] + ox, seg[:, 1] + oy
                    jx = np.sin(gy_ / 37.0 + gx_ / 91.0) + 0.5 * np.sin(gx_ / 23.0)
                    jy = np.sin(gx_ / 41.0 - gy_ / 77.0) + 0.5 * np.sin(gy_ / 29.0)
                    seg = seg + np.stack([jx, jy], 1) * st['jit'] * 0.8
                else:
                    jit = np.cumsum(rng.normal(0, st['jit'], (m, 2)), 0); jit -= np.linspace(jit[0], jit[-1], m)
                    seg = seg + jit * 0.35
                out.append((seg, w))
            # gap before the next stroke
            g = 0.0 if stable else (rng.uniform(*st['gap']) if rng.random() < st['gap_p'] else 0.0)
            i = j + int(g / 1.5)
    return out

def draw(strokes_, H, W, st, rng, ss=2):
    """Draw tapered pressure strokes into an alpha mask (supersampled)."""
    A = np.zeros((H * ss, W * ss), np.uint8)
    base = st['w']
    for seg, w in strokes_:
        m = len(seg)
        t = np.linspace(0, 1, m)
        taper = np.clip(np.minimum(t / st['taper'], (1 - t) / st['taper']), 0, 1) ** 0.8
        if st.get('stable'):
            ox, oy = st.get('_off', (0, 0)); press = 1 + st['press'] * np.sin((seg[:, 0] + ox) / 53.0 + (seg[:, 1] + oy) / 47.0)
        else:
            press = 1 + st['press'] * np.sin(t * math.pi * rng.uniform(0.6, 1.6) + rng.uniform(0, 6))
        ww = base * w * press * (st['floor'] + (1 - st['floor']) * taper)
        ww = np.maximum(ww, st.get('minw', 0.35))
        tg = np.gradient(seg, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True) + 1e-6
        nm = np.stack([-tg[:, 1], tg[:, 0]], 1)
        L = seg + nm * ww[:, None] / 2; R = seg - nm * ww[:, None] / 2
        poly = np.vstack([L, R[::-1]]) * ss
        cv2.fillPoly(A, [np.round(poly * 4).astype(np.int32)], 255, cv2.LINE_AA, shift=2)
        for q, r in ((seg[0], ww[0]), (seg[-1], ww[-1])):
            cv2.circle(A, (int(q[0] * ss * 4), int(q[1] * ss * 4)), max(1, int(r / 2 * ss * 4)), 255, -1, cv2.LINE_AA, shift=2)
    return cv2.resize(A, (W, H), interpolation=cv2.INTER_AREA)

def ink(prefix, st, seed=1):
    rng = np.random.default_rng(seed)
    beauty, ids, nrm, d = load(prefix)
    H, W = ids.shape
    Wt, scale = edges(ids, nrm, d, st['near'], st['far'], st.get('crease', 0.33))
    E = (Wt > 0).astype(np.uint8) * 255
    E = cv2.morphologyEx(E, cv2.MORPH_CLOSE, np.ones((2, 2), np.uint8))
    skel = cv2.ximgproc.thinning(E) > 0
    chains = trace(skel)
    lum = cv2.cvtColor(beauty, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255.0
    S = strokes(chains, Wt, scale, lum, st, rng)
    A = draw(S, H, W, st, rng)
    ink.wt = Wt
    return beauty, A, d, ids

def finish(beauty, A, d, ids, st, fin, rng):
    H, W = d.shape
    img = beauty.astype(np.float32) / 255.0
    near, far = st['near'], st['far']
    z = near + d * (far - near)
    # painterly base (soft painted version)
    if fin.get('paint'):
        # paint the room with the near things removed (filled from around them), so no colour bleeds out of the characters
        import os
        cm = f"{fin['_prefix']}.char.png"
        charm = (cv2.imread(cm, cv2.IMREAD_GRAYSCALE) > 127) if os.path.exists(cm) else (z < fin.get('paint_z', 4.5))
        nearm = cv2.dilate(charm.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(np.float32)
        bgm = 1 - nearm
        fill = cv2.GaussianBlur(img * bgm[..., None], (0, 0), 30) / (cv2.GaussianBlur(bgm, (0, 0), 30)[..., None] + 1e-4)
        room = img * bgm[..., None] + fill * nearm[..., None]
        u8 = (np.clip(room, 0, 1) * 255).astype(np.uint8)
        oil = cv2.xphoto.oilPainting(cv2.cvtColor(u8, cv2.COLOR_RGB2BGR), fin['paint'], 1)
        painted = cv2.cvtColor(oil, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        painted = brush_layer(painted, rng, fin.get('brush', 9000), fin.get('brush_len', (8, 22)))
        # near things get a light paint of their own (small kernel, so faces keep their shapes)
        u8n = (np.clip(img, 0, 1) * 255).astype(np.uint8)
        oiln = cv2.cvtColor(cv2.xphoto.oilPainting(cv2.cvtColor(u8n, cv2.COLOR_RGB2BGR), 2, 1), cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
        nc = cv2.GaussianBlur(charm.astype(np.float32), (0, 0), 0.8)
        painted = painted * (1 - nc[..., None]) + oiln * nc[..., None]
        bgm, nearm = 1 - nc, nc
        # characters and near things keep their detail (faces must stay readable); the room gets the full brush
        k = (bgm + nearm * fin.get('paint_near', 0.6))[..., None]
        img = img * (1 - k) + painted * k
    if fin.get('meanshift'):
        # flatten into clean colour shapes (cel look): small detail and texture merge into flat fills
        sp, sr = fin['meanshift']
        u8 = cv2.cvtColor((np.clip(img, 0, 1) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
        u8 = cv2.pyrMeanShiftFiltering(u8, sp, sr, maxLevel=1)
        img = cv2.cvtColor(u8, cv2.COLOR_BGR2RGB).astype(np.float32) / 255.0
    if fin.get('flat'):
        # flatten texture inside each tone so colour reads as flat fills
        u8 = (img * 255).astype(np.uint8)
        img = cv2.bilateralFilter(u8, 9, 40, 9).astype(np.float32) / 255.0
    # ink: colour lines (dark tint of the paint underneath) or a fixed ink colour
    a = (A.astype(np.float32) / 255.0)[..., None] * fin.get('ink_alpha', 1.0)
    if fin.get('ink_tint'):
        inkc = np.clip(img * fin['ink_tint'], 0, 1)
    else:
        inkc = np.array(fin['ink'], np.float32)[None, None, :] / 255.0
    img = img * (1 - a) + inkc * a
    # steam / smoke puffs (screen position + depth): hidden behind anything nearer than the puff
    for pf in fin.get('steam', []):
        lay = np.zeros((H, W), np.float32)
        x0, y0, r0 = pf['x'], pf['y'], pf['r']
        for k in range(pf.get('n', 14)):
            ox, oy = rng.normal(0, r0 * 0.5), -abs(rng.normal(0, r0 * 0.9)) * pf.get('rise', 1.0)
            rr = r0 * rng.uniform(0.35, 0.8) * (1 + abs(oy) / (r0 * 2))
            cv2.circle(lay, (int(x0 + ox), int(y0 + oy)), int(rr), float(rng.uniform(0.35, 0.8)), -1, cv2.LINE_AA)
        lay = cv2.GaussianBlur(lay, (0, 0), r0 * 0.22)
        nz = cv2.resize(rng.random((H // 16 + 1, W // 16 + 1)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
        lay = lay * (0.55 + 0.6 * nz) * (z > pf['z']).astype(np.float32)
        lay = np.clip(lay * pf.get('a', 0.6), 0, 1)[..., None]
        img = img * (1 - lay) + np.array(pf.get('col', [235, 228, 220]), np.float32)[None, None] / 255.0 * lay
    # haze with depth (air between us and the far wall)
    hz = (1 - np.exp(-np.maximum(z - fin.get('haze_start', 2.0), 0) * fin.get('haze', 0.05)))[..., None]
    hz[d >= 0.999] = fin.get('haze_sky', 0.4)
    img = img * (1 - hz) + np.array(fin['haze_col'], np.float32)[None, None] / 255.0 * hz
    # light rays: radial blur of the brightest far pixels (the windows) through the haze
    if fin.get('rays'):
        lum = cv2.cvtColor((np.clip(beauty, 0, 255)).astype(np.uint8), cv2.COLOR_RGB2GRAY)
        src = ((lum > fin.get('ray_thr', 235)) & (z > fin.get('ray_minz', 4))).astype(np.float32)
        cx, cy = fin['ray_from']
        if fin.get('_rays') is not None:
            rays = fin['_rays']          # precomputed for the whole frame (a window render reuses the shot's rays)
        else:
            sm = cv2.resize(src, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
            sm = cv2.GaussianBlur(sm, (0, 0), 1.5)
            rays = radial_blur(sm, cx * W / 2, cy * H / 2, fin.get('ray_len', 0.6))
            rays = cv2.resize(cv2.GaussianBlur(rays, (0, 0), 3), (W, H), interpolation=cv2.INTER_LINEAR)
        if fin.get('_rays') is None: rays = np.clip(rays / (rays.max() + 1e-6), 0, 1) ** fin.get('ray_gamma', 1.3)
        if fin.get('_save_rays'): np.save(fin['_save_rays'], rays.astype(np.float16))
        img = img + rays[..., None] * np.array(fin['ray_col'], np.float32)[None, None] / 255.0 * fin['rays']
        if not fin.get('_skip_post'): img = add_dust(img, rays, fin, rng)
    # depth of field: near foreground strongly blurred, far wall slightly soft
    if fin.get('dof'):
        zf, k = fin['dof']['focus'], fin['dof']['k']
        coc = np.clip((np.abs(1.0 / np.maximum(z, 0.05) - 1.0 / zf) - fin['dof'].get('band', 0.06)) * k, 0, 1)  # a band around the focus stays sharp
        coc[d >= 0.999] = min(1.0, abs(1.0 / far - 1.0 / zf) * k)
        # behind the focus plane, blur only what is behind (the sharp characters must not smear into the wall)
        farm = (z > zf * 1.25).astype(np.float32)
        fill = gblur(img * farm[..., None], 20) / (gblur(farm, 20)[..., None] + 1e-4)
        imgf = img * farm[..., None] + fill * (1 - farm[..., None])
        sig = (2, 5, 10, 18)
        farb = (z > zf * 1.25)[..., None]
        idx = coc * len(sig)
        out = np.zeros_like(img)
        for li in range(len(sig) + 1):
            wgt = np.clip(1 - np.abs(idx - li), 0, 1)
            if not wgt.any(): continue
            if li == 0: lv = img
            else:
                s_ = sig[li - 1]
                lv = np.where(farb, gblur(imgf, s_), gblur(img, s_))
            out += lv * wgt[..., None]
        img = out
    # rim light: a thin bright edge on the side of near forms that faces the back light
    if fin.get('rim'):
        rm = fin['rim']
        nrm = cv2.cvtColor(cv2.imread(fin['_prefix'] + '.normal.png'), cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1
        L = np.array(rm['dir'], np.float32); L /= np.linalg.norm(L)
        facing = np.clip(nrm[..., 0] * L[0] + nrm[..., 1] * L[1], 0, 1)
        edge = np.clip(1 - np.abs(nrm[..., 2]), 0, 1) ** rm.get('pow', 3.0)
        sil = (fin['_wt'] >= 0.8).astype(np.uint8)
        near_sil = cv2.GaussianBlur(cv2.dilate(sil, np.ones((9, 9), np.uint8)).astype(np.float32), (0, 0), 3)
        import os
        cm = f"{fin['_prefix']}.char.png"
        only = (cv2.imread(cm, cv2.IMREAD_GRAYSCALE) > 127).astype(np.float32) if os.path.exists(cm) else 1.0
        mask = (facing * edge * near_sil * only * (z < rm.get('maxz', 6)) * (d < 0.999)).astype(np.float32)
        mask = cv2.GaussianBlur(mask, (0, 0), 0.7)
        img = img + mask[..., None] * np.array(rm['col'], np.float32)[None, None] / 255.0 * rm.get('amt', 1.0)
    # grade
    g = fin.get('grade', {})
    if g:
        img = np.clip(img, 0, None)
        img = (img - 0.5) * g.get('contrast', 1.0) + 0.5 + g.get('lift', 0.0)
        hsv = cv2.cvtColor(np.clip(img, 0, 1).astype(np.float32), cv2.COLOR_RGB2HSV)
        hsv[..., 1] = np.clip(hsv[..., 1] * g.get('sat', 1.0), 0, 1)
        img = cv2.cvtColor(hsv, cv2.COLOR_HSV2RGB)
        if 'shadow_tint' in g:
            l = img.mean(2, keepdims=True)
            sh = np.clip(1 - l * 2.2, 0, 1)
            img = img * (1 - sh * 0.35) + np.array(g['shadow_tint'], np.float32)[None, None] / 255.0 * sh * 0.35
    if fin.get('mid'):
        # brighter midtones, same blacks and whites: y = x + a*x*(1-x)
        img = np.clip(img, 0, 1); img = img + fin['mid'] * img * (1 - img)
    # paper / canvas grain and vignette
    if fin.get('grain'):
        n = rng.normal(0, 1, (H // 2, W // 2)).astype(np.float32)
        n = cv2.resize(cv2.GaussianBlur(n, (0, 0), 0.8), (W, H))
        img = img * (1 + n[..., None] * fin['grain'])
    if fin.get('canvas'):
        img = img * canvas_tex(H, W, rng)[..., None] ** fin['canvas']
    if fin.get('gain', 1.0) != 1.0:
        img = img * fin['gain']
    if not fin.get('_skip_post'): img = vignette(img, fin)
    return (np.clip(img, 0, 1) * 255).astype(np.uint8)

def add_dust(img, rays, fin, rng):
    """Specks floating in the light beams (float image 0..1)."""
    H, W = rays.shape
    nd = fin.get('dust', 400)
    if not nd: return img
    dust = np.zeros((H, W), np.float32)
    tt = fin.get('t', 0.0)
    for _ in range(nd):
        x, y = int(rng.integers(0, W) + 9 * tt) % W, int(rng.integers(0, H) - 14 * tt) % H
        if rays[y, x] < 0.15: continue
        r = rng.uniform(2.0, 4.5)
        cv2.circle(dust, (int(x * 4), int(y * 4)), int(r * 4), float(rng.uniform(0.4, 1.0)), -1, cv2.LINE_AA, shift=2)
    dust = cv2.GaussianBlur(dust, (0, 0), 1.8) * rays
    return img + dust[..., None] * np.array(fin['ray_col'], np.float32)[None, None] / 255.0 * 0.9

def vignette(img, fin):
    H, W = img.shape[:2]
    yy, xx = np.mgrid[0:H, 0:W]
    v = ((xx / W - 0.5) ** 2 + (yy / H - 0.5) ** 2 * 0.9)
    return img * (1 - fin.get('vignette', 0.35) * np.clip(v * 2.2, 0, 1)[..., None])

def run(prefix, cfg, outp, write_lines=True):
    rng = np.random.default_rng(cfg.get('seed', 3))
    beauty, A, d, ids = ink(prefix, cfg['ink'], cfg.get('seed', 3))
    if write_lines: cv2.imwrite(outp.replace('.png', '.lines.png'), 255 - A)
    cfg['finish']['_prefix'] = prefix
    cfg['finish']['_wt'] = ink.wt
    out = finish(beauty, A, d, ids, cfg['ink'], cfg['finish'], rng)
    cv2.imwrite(outp, cv2.cvtColor(out, cv2.COLOR_RGB2BGR))
    return out

def gblur(x, s):
    """Gaussian blur; wide blurs are done at a quarter (or half) size and scaled back (same look, much faster)."""
    if s < 4: return cv2.GaussianBlur(x, (0, 0), s)
    f = 4 if s >= 8 else 2
    H, W = x.shape[:2]
    sm = cv2.resize(x, (max(1, W // f), max(1, H // f)), interpolation=cv2.INTER_AREA)
    return cv2.resize(cv2.GaussianBlur(sm, (0, 0), s / f), (W, H), interpolation=cv2.INTER_LINEAR)

def radial_blur(src, cx, cy, length, steps=48):
    H, W = src.shape
    acc = np.zeros_like(src)
    for i in range(steps):
        s = 1.0 - length * i / steps
        M = np.float32([[s, 0, cx * (1 - s)], [0, s, cy * (1 - s)]])
        acc += cv2.warpAffine(src, M, (W, H), flags=cv2.INTER_LINEAR) * (1 - i / steps)
    return acc / steps

def brush_layer(img, rng, n, ln):
    """Short brush daubs that follow the form (along edges of colour), sampled from the paint underneath."""
    H, W = img.shape[:2]
    u8 = (img * 255).astype(np.uint8)
    blur = cv2.GaussianBlur(u8, (0, 0), 2)
    g = cv2.cvtColor(blur, cv2.COLOR_RGB2GRAY).astype(np.float32)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=5); gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=5)
    out = u8.copy()
    lay = u8.copy()
    for _ in range(n):
        x, y = int(rng.integers(0, W)), int(rng.integers(0, H))
        a = math.atan2(gy[y, x], gx[y, x]) + math.pi / 2 + rng.normal(0, 0.25)
        L = rng.uniform(*ln)
        c = blur[y, x].astype(int) + rng.integers(-10, 11, 3)
        x2, y2 = x + math.cos(a) * L, y + math.sin(a) * L
        cv2.line(lay, (int(x * 4), int(y * 4)), (int(x2 * 4), int(y2 * 4)), tuple(int(v) for v in np.clip(c, 0, 255)), int(rng.uniform(3, 7)), cv2.LINE_AA, shift=2)
    out = cv2.addWeighted(out, 0.45, lay, 0.55, 0)
    return out.astype(np.float32) / 255.0

def canvas_tex(H, W, rng):
    n = rng.normal(0, 1, (H // 3, W // 3)).astype(np.float32)
    n = cv2.resize(cv2.GaussianBlur(n, (0, 0), 1.2), (W, H))
    weave = (np.sin(np.arange(W) * 1.9)[None, :] * 0.5 + np.sin(np.arange(H) * 1.9)[:, None] * 0.5) * 0.02
    t = 1 + n * 0.035 + weave
    return np.clip(t, 0.85, 1.1).astype(np.float32)

if __name__ == '__main__':
    if sys.argv[1] == '--batch':
        # many frames in one process (saves the start-up cost per frame): lines of "prefix cfg.json out.png"
        for line in open(sys.argv[2]):
            if line.strip():
                pr, cf, op = line.split()
                run(pr, json.load(open(cf)), op)
        print('ok batch')
    else:
        prefix, cfgp, outp = sys.argv[1], sys.argv[2], sys.argv[3]
        run(prefix, json.load(open(cfgp)), outp)
        print('ok', outp)
