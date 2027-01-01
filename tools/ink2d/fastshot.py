# Fast shot renderer for the ink look (generic tool, no story content).
# Modes:
#   full    every frame: 5 passes at full size, then ink (batch, 2 processes)
#   locked  camera does not move: the background is rendered and inked ONCE for this shot only, then only the
#           window where something moves is rendered per frame; repeated character drawings (12 fps on a 24 fps
#           shot) are rendered once and reused within the shot. Nothing is shared between shots.
#   half    camera moves: the whole frame at half size, the characters' window at full size, pasted back in.
#   flat    flat 2D cartoon look (flat2d.py): two flat tones per part, smooth thick/thin lines, painted background.
# Usage: python3 fastshot.py --bundle B --props shot.json --frames a-b --ink 'cfg_{:04d}.json' --out DIR --mode M
import shutil, argparse, json, math, os, subprocess, sys, time
from multiprocessing import Pool
import cv2, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ink2d as K

CH = os.environ.get('INK_CHROME') or ('/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
      if os.path.exists('/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell') else None)
ENGINE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PASSES = ('beauty', 'id', 'normal', 'depth', 'char', 'albedo')
T = {}

def lap(k, t0):
    T[k] = T.get(k, 0) + time.time() - t0

def render(bundle, props, outdir, frames, conc=1):
    shutil.rmtree(outdir, ignore_errors=True); os.makedirs(outdir, exist_ok=True)   # a reused work folder must not hand back an older range's frames
    pf = outdir.rstrip('/') + '.props.json'; json.dump(props, open(pf, 'w'))
    subprocess.run(['npx', 'remotion', 'render', bundle, 'InkScene', outdir, '--sequence', '--image-format=png', f'--props={pf}',
                    f'--frames={frames}', f'--concurrency={conc}', '--log=error', '--gl=swangle', '--timeout=240000']
                   + ([f'--browser-executable={CH}'] if CH else []), cwd=ENGINE, check=True)
    fs = sorted(os.listdir(outdir), key=lambda n: int(n.split('-')[1].split('.')[0]) if n.startswith('element-') else -1)
    return [os.path.join(outdir, n) for n in fs if n.startswith('element-')]

def render_passes(bundle, props, root, frames, passes=PASSES):
    out = {}
    for ps in passes:
        p = dict(props, outline=False); p['pass'] = ps
        out[ps] = render(bundle, p, f'{root}/{ps}', frames)
    return out

def write_dec_depth(path, d):
    v = np.clip(d, 0, 1) * 255.0
    r = np.floor(v); g = np.floor((v - r) * 255.0); b = np.round(((v - r) * 255.0 - g) * 255.0)
    cv2.imwrite(path, cv2.merge([b, g, r]).astype(np.uint8))

def read_depth(path):
    dep = cv2.cvtColor(cv2.imread(path), cv2.COLOR_BGR2RGB)
    return (dep[..., 0].astype(np.float32) + dep[..., 1] / 255.0 + dep[..., 2] / 65025.0) / 255.0

# ---------------------------------------------------------------- ink workers
def ink_job(job):
    cv2.setNumThreads(1)   # one thread per process: the pool already uses every core
    prefix, cfgp, outp, extra = job
    cfg = json.load(open(cfgp))
    st, fin = cfg['ink'], cfg['finish']
    if extra.get('off'): st['_off'] = extra['off']
    if extra.get('skip_post'): fin['_skip_post'] = True
    if extra.get('save_rays'): fin['_save_rays'] = extra['save_rays']
    if extra.get('rays'):
        x, y, w, h = extra['crop']; fin['_rays'] = np.load(extra['rays']).astype(np.float32)[y:y + h, x:x + w]
    K.run(prefix, cfg, outp, write_lines=False)
    return outp

def ink_many(jobs, procs=os.cpu_count() or 2):
    with Pool(procs) as pool: return pool.map(ink_job, jobs, chunksize=max(1, len(jobs) // (procs * 4)))

def post(img_u8, rays, cfgp):
    cfg = json.load(open(cfgp)); fin = cfg['finish']
    img = img_u8.astype(np.float32) / 255.0
    if rays is not None and fin.get('rays'): img = K.add_dust(img, rays, fin, np.random.default_rng(cfg.get('seed', 3)))
    img = K.vignette(img, fin)
    return (np.clip(img, 0, 1) * 255).astype(np.uint8)

# ---------------------------------------------------------------- modes
def mode_full(a, frames, props, inkp, out, bundle, work):
    t0 = time.time(); P = render_passes(bundle, props, f'{work}/p', f'{a}-{frames[-1]}'); lap('render passes', t0)
    t0 = time.time(); jobs = []
    for i, f in enumerate(frames):
        d = f'{work}/fr_{f:04d}'; os.makedirs(d, exist_ok=True)
        for ps in PASSES:
            dst = f'{d}/f.{ps}.png'
            if os.path.lexists(dst): os.remove(dst)
            os.symlink(P[ps][i], dst)
        jobs.append((f'{d}/f', inkp.format(f), f'{out}/f_{f:04d}.png', {}))
    ink_many(jobs); lap('ink', t0)

def flat_job(job):
    cv2.setNumThreads(1)
    import flat2d as F2
    prefix, cfgp, outp, smear = job
    cfg = json.load(open(cfgp)); F2.run(prefix, cfg.get('flat', {}), outp, smear)
    return outp

def mode_flat(a, frames, props, inkp, out, bundle, work):
    """the flat 2D cartoon look: every frame's passes, then flat2d (two tones, smooth lines, painted background)."""
    t0 = time.time(); P = render_passes(bundle, props, f'{work}/p', f'{a}-{frames[-1]}'); lap('render passes', t0)
    t0 = time.time(); jobs = []
    for i, f in enumerate(frames):
        d = f'{work}/fr_{f:04d}'; os.makedirs(d, exist_ok=True)
        for ps in PASSES:
            dst = f'{d}/f.{ps}.png'
            if os.path.lexists(dst): os.remove(dst)
            os.symlink(P[ps][i], dst)
    for f in frames:
        cfg = json.load(open(inkp.format(f))); sm = cfg.get('smear_from')
        sp = f'{work}/fr_{f - sm:04d}/f' if sm and (f - sm) in frames else None
        jobs.append((f'{work}/fr_{f:04d}/f', inkp.format(f), f'{out}/f_{f:04d}.png', sp))
    with Pool(os.cpu_count() or 2) as pool: pool.map(flat_job, jobs)
    lap('flat', t0)

def mode_locked(a, frames, props, inkp, out, bundle, work, W, H):
    fps, cfps = props.get('fps', 24), props.get('charFps') or props.get('fps', 24)
    props = dict(props, objects=[o for o in props['objects'] if o['kind'] != 'motes'])   # 3D motes would freeze: dust comes from the finish
    # 1) this shot's background (everything that does not move), rendered and inked once
    t0 = time.time()
    bgp = render_passes(bundle, dict(props, hideMoving=True), f'{work}/bg', f'{a}-{a}')
    bgd = f'{work}/bgf'; os.makedirs(bgd, exist_ok=True)
    for ps in PASSES: os.replace(bgp[ps][0], f'{bgd}/f.{ps}.png')
    lap('background passes (once)', t0)
    t0 = time.time()
    ink_job((f'{bgd}/f', inkp.format(a), f'{work}/bg_ink.png', {'skip_post': True, 'save_rays': f'{work}/rays.npy'}))
    rays = np.load(f'{work}/rays.npy').astype(np.float32)
    lap('background ink (once)', t0)
    # 2) where does anything move? small renders of the full scene vs the background, union of differences
    t0 = time.time()
    lw, lh = W // 4, H // 4
    low = dict(props, w=lw, h=lh, pass_=None)
    lbg = render(bundle, dict(low, hideMoving=True), f'{work}/lowbg', f'{a}-{a}')[0]
    samp = sorted(set(frames[::3] + [frames[-1]]))
    lfr = render(bundle, dict(low, frameMap=samp), f'{work}/low', f'0-{len(samp) - 1}')
    B = cv2.imread(lbg).astype(np.int16); m = np.zeros((lh, lw), bool)
    for fpath in lfr: m |= np.abs(cv2.imread(fpath).astype(np.int16) - B).max(2) > 10
    ys, xs = np.nonzero(cv2.dilate(m.astype(np.uint8), np.ones((3, 3), np.uint8)))
    pad = 40
    x0, x1 = max(0, int(xs.min()) * 4 - pad), min(W, (int(xs.max()) + 1) * 4 + pad)
    y0, y1 = max(0, int(ys.min()) * 4 - pad), min(H, (int(ys.max()) + 1) * 4 + pad)
    x0, y0 = x0 // 2 * 2, y0 // 2 * 2; cw, chh = (x1 - x0) // 2 * 2, (y1 - y0) // 2 * 2
    lap('find moving window', t0)
    # 3) one render per character drawing (12 fps characters on 24 fps: every other frame repeats)
    step = lambda f: math.floor(f / fps * cfps + 1e-6)
    uniq, owner = [], {}
    for f in frames:
        if not uniq or step(uniq[-1]) != step(f): uniq.append(f)
        owner[f] = uniq[-1]
    t0 = time.time()
    cp = dict(props, w=cw, h=chh, view={'full': [W, H], 'keys': [{'f': 0, 'off': [x0, y0]}]}, frameMap=uniq)
    P = render_passes(bundle, cp, f'{work}/win', f'0-{len(uniq) - 1}')
    lap('window passes', t0)
    t0 = time.time(); jobs = []
    for i, f in enumerate(uniq):
        d = f'{work}/wr_{f:04d}'; os.makedirs(d, exist_ok=True)
        for ps in PASSES:
            dst = f'{d}/f.{ps}.png'
            if os.path.lexists(dst): os.remove(dst)
            os.symlink(P[ps][i], dst)
        jobs.append((f'{d}/f', inkp.format(f), f'{work}/wink_{f:04d}.png', {'off': [x0, y0], 'skip_post': True, 'rays': f'{work}/rays.npy', 'crop': [x0, y0, cw, chh]}))
    ink_many(jobs); lap('window ink', t0)
    # 4) paste each window into the background where it differs, feathered; then dust + vignette on the full frame
    t0 = time.time()
    bg_ink = cv2.imread(f'{work}/bg_ink.png'); bgb = cv2.imread(f'{bgd}/f.beauty.png')[y0:y0 + chh, x0:x0 + cw].astype(np.int16)
    edge = np.ones((chh, cw), np.float32)
    for side, at in (('l', x0 > 0), ('r', x0 + cw < W), ('t', y0 > 0), ('b', y0 + chh < H)):
        if not at: continue
        ramp = np.clip(np.arange(24) / 16.0 - 0.3, 0, 1).astype(np.float32)
        if side == 'l': edge[:, :24] *= ramp[None]
        if side == 'r': edge[:, -24:] *= ramp[::-1][None]
        if side == 't': edge[:24] *= ramp[:, None]
        if side == 'b': edge[-24:] *= ramp[::-1][:, None]
    cache = {}
    for f in frames:
        u = owner[f]
        if u not in cache:
            wb = cv2.imread(f'{work}/wr_{u:04d}/f.beauty.png').astype(np.int16)
            mk = (np.abs(wb - bgb).max(2) > 6).astype(np.uint8)
            mk = cv2.GaussianBlur(cv2.dilate(mk, np.ones((21, 21), np.uint8)).astype(np.float32), (0, 0), 5) * edge
            cache = {u: (cv2.imread(f'{work}/wink_{u:04d}.png').astype(np.float32), mk[..., None])}
        wi, mk = cache[u]
        img = bg_ink.copy()
        reg = img[y0:y0 + chh, x0:x0 + cw].astype(np.float32)
        img[y0:y0 + chh, x0:x0 + cw] = (reg * (1 - mk) + wi * mk).astype(np.uint8)
        rgb = post(cv2.cvtColor(img, cv2.COLOR_BGR2RGB), rays, inkp.format(f))
        cv2.imwrite(f'{out}/f_{f:04d}.png', cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    lap('composite + dust', t0)
    return {'window': [x0, y0, cw, chh], 'renders': len(uniq), 'frames': len(frames)}

def mode_half(a, frames, props, inkp, out, bundle, work, W, H):
    hw, hh = W // 2, H // 2
    t0 = time.time()
    Ph = render_passes(bundle, dict(props, w=hw, h=hh), f'{work}/half', f'{a}-{frames[-1]}')
    lap('half-size passes', t0)
    # the characters' box in every frame, from the half-size character pass
    t0 = time.time(); boxes = []
    for pth in Ph['char']:
        c = cv2.imread(pth, cv2.IMREAD_GRAYSCALE) > 127
        ys, xs = np.nonzero(c)
        boxes.append(None if not len(xs) else (int(xs.min()) * 2, int(ys.min()) * 2, int(xs.max()) * 2 + 2, int(ys.max()) * 2 + 2))
    pad = 56
    bw = min(W, max([b[2] - b[0] for b in boxes if b] + [64]) + 2 * pad) // 2 * 2
    bh = min(H, max([b[3] - b[1] for b in boxes if b] + [64]) + 2 * pad) // 2 * 2
    keys, offs = [], {}
    for f, b in zip(frames, boxes):
        cx, cy = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) if b else (W / 2, H / 2)
        ox = int(min(max(0, cx - bw / 2), W - bw)) // 2 * 2; oy = int(min(max(0, cy - bh / 2), H - bh)) // 2 * 2
        offs[f] = (ox, oy); keys.append({'f': f, 'off': [ox, oy]})
    lap('find character boxes', t0)
    t0 = time.time()
    Pw = render_passes(bundle, dict(props, w=bw, h=bh, view={'full': [W, H], 'keys': keys}), f'{work}/win', f'{a}-{frames[-1]}')
    lap('full-size character window passes', t0)
    # assemble full-size passes: half-size scaled up, the full-size window pasted in (beauty feathered)
    t0 = time.time()
    fe = np.ones((bh, bw), np.float32); r = np.clip(np.arange(20) / 14.0, 0, 1).astype(np.float32)
    fe[:, :20] *= r[None]; fe[:, -20:] *= r[::-1][None]; fe[:20] *= r[:, None]; fe[-20:] *= r[::-1][:, None]
    jobs = []
    for i, f in enumerate(frames):
        ox, oy = offs[f]; d = f'{work}/as_{f:04d}'; os.makedirs(d, exist_ok=True)
        for ps in PASSES:
            hp, wp = Ph[ps][i], Pw[ps][i]
            if ps == 'depth':
                full = cv2.resize(read_depth(hp), (W, H), interpolation=cv2.INTER_LINEAR)
                full[oy:oy + bh, ox:ox + bw] = read_depth(wp); write_dec_depth(f'{d}/f.depth.png', full); continue
            src = cv2.imread(hp)
            full = cv2.resize(src, (W, H), interpolation=cv2.INTER_NEAREST if ps in ('id', 'char') else cv2.INTER_LINEAR)
            win = cv2.imread(wp)
            if ps == 'beauty':
                reg = full[oy:oy + bh, ox:ox + bw].astype(np.float32)
                full[oy:oy + bh, ox:ox + bw] = (reg * (1 - fe[..., None]) + win.astype(np.float32) * fe[..., None]).astype(np.uint8)
            else:
                full[oy:oy + bh, ox:ox + bw] = win
            cv2.imwrite(f'{d}/f.{ps}.png', full)
        jobs.append((f'{d}/f', inkp.format(f), f'{out}/f_{f:04d}.png', {}))
    lap('assemble passes', t0)
    t0 = time.time(); ink_many(jobs); lap('ink', t0)
    return {'window': [bw, bh], 'frames': len(frames)}

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--bundle'); ap.add_argument('--props'); ap.add_argument('--frames'); ap.add_argument('--ink')
    ap.add_argument('--out'); ap.add_argument('--mode', default='full'); ap.add_argument('--work', default=None)
    A = ap.parse_args()
    props = json.load(open(A.props)); W, H = props['w'], props['h']
    a, b = map(int, A.frames.split('-')); frames = list(range(a, b + 1))
    os.makedirs(A.out, exist_ok=True); work = A.work or A.out + '_work'; os.makedirs(work, exist_ok=True)
    t_all = time.time()
    info = {'full': lambda: mode_full(a, frames, props, A.ink, A.out, A.bundle, work),
            'locked': lambda: mode_locked(a, frames, props, A.ink, A.out, A.bundle, work, W, H),
            'half': lambda: mode_half(a, frames, props, A.ink, A.out, A.bundle, work, W, H),
            'flat': lambda: mode_flat(a, frames, props, A.ink, A.out, A.bundle, work)}[A.mode]()
    total = time.time() - t_all
    rep = {'mode': A.mode, 'frames': len(frames), 'total_s': round(total, 1), 'per_frame_s': round(total / len(frames), 2),
           'stages_s': {k: round(v, 1) for k, v in T.items()}, 'info': info}
    json.dump(rep, open(f'{A.out}/timing.json', 'w'), indent=1); print(json.dumps(rep))
