"""Stadium sound for sports-show episodes, synthesized (our own work, no samples).

    python3 tools/show/audio.py <show.json> <out.wav> [--music music.wav]

Reads the show config and places: crowd bed that rises with the race, "set" hush, starter gun,
crowd roar at the go, footstep patter while racing, hammer whooshes, the hit thud + crowd "ohh",
a replay stinger (slowed audio feel), and a riser + hit under cliffhanger cards. Music is ducked
under the hook text and the replay. Deterministic (fixed seed).
"""
import argparse
import json

import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument('show')
ap.add_argument('out')
ap.add_argument('--music')
a = ap.parse_args()
c = json.load(open(a.show))
SR = 48000
D = c['duration']
N = int(D * SR)
rng = np.random.default_rng(11)
L = np.zeros(N)
R = np.zeros(N)
rp = c.get('replay')
rp_len = (rp['to'] - rp['from']) / rp['factor'] if rp else 0


def vt_of_st(st):
    """Video time when sim time st plays live (after the replay window it is shifted)."""
    if not rp or st < rp['at']:
        return st
    return st + rp_len


def in_replay(vt):
    return bool(rp) and rp['at'] <= vt < rp['at'] + rp_len


def put(sig, vt, gain=1.0, pan=0.0):
    i = int(vt * SR)
    if i >= N or i + len(sig) <= 0:
        return
    s = sig[max(0, -i):]
    i = max(0, i)
    n = min(len(s), N - i)
    L[i:i + n] += s[:n] * gain * (1 - max(0, pan))
    R[i:i + n] += s[:n] * gain * (1 + min(0, pan))


def lp(x, a_):
    """One-pole low-pass (a_ near 1 = darker)."""
    y = np.empty_like(x)
    acc = 0.0
    for k in range(len(x)):
        acc = a_ * acc + (1 - a_) * x[k]
        y[k] = acc
    return y


def lp_fast(x, cutoff):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / np.sqrt(1 + (f / cutoff) ** 4)
    return np.fft.irfft(X, len(x))


def bp_fast(x, lo, hi):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= (1 / np.sqrt(1 + (f / hi) ** 4)) * (1 / np.sqrt(1 + (lo / np.maximum(f, 1)) ** 4))
    return np.fft.irfft(X, len(x))


def env(n, attack, decay):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-np.maximum(0, t - attack) / decay)


# --- crowd bed: band-limited noise with slow murmur + many small cheers ---------------------
t = np.arange(N) / SR
gun_vt = c['gun']
level = np.interp(t, [0, 3, gun_vt - 1.0, gun_vt - 0.4, gun_vt, gun_vt + 1.2, D], [0.35, 0.45, 0.5, 0.18, 0.2, 1.0, 0.8])
for e in c['events']:
    v = vt_of_st(e['t'])
    level += 0.6 * np.exp(-np.maximum(0, t - v) / 1.6) * (t >= v)
if rp:
    level = np.where((t >= rp['at']) & (t < rp['at'] + rp_len), level * 0.45, level)
for ch, arr in ((0, L), (1, R)):
    n = bp_fast(rng.standard_normal(N), 250, 2600)
    murmur = 0.75 + 0.25 * lp_fast(rng.standard_normal(N), 3) * 6
    arr += n / np.std(n) * 0.06 * level * np.clip(murmur, 0.4, 1.4)
# scattered whoops and claps
for _ in range(int(D * 9)):
    v = rng.uniform(0, D)
    lv = np.interp(v, t[::480], level[::480])
    if rng.random() > lv:
        continue
    dur = rng.uniform(0.15, 0.45)
    n = int(dur * SR)
    f0 = rng.uniform(500, 1100)
    tt = np.arange(n) / SR
    whoop = np.sin(2 * np.pi * (f0 * tt + rng.uniform(150, 500) * tt ** 2)) * env(n, 0.03, dur / 3)
    put(bp_fast(whoop + 0.3 * rng.standard_normal(n) * env(n, 0.005, 0.05), 300, 3000), v, 0.025, rng.uniform(-0.8, 0.8))

# --- starter gun + roar ---------------------------------------------------------------------
n = int(0.9 * SR)
shot = rng.standard_normal(n) * env(n, 0.001, 0.05) + 0.6 * lp_fast(rng.standard_normal(n), 400) * env(n, 0.002, 0.3)
put(shot / np.max(np.abs(shot)), gun_vt, 0.6)
n = int(2.5 * SR)
roar = bp_fast(rng.standard_normal(n), 300, 3500) * env(n, 0.25, 1.2)
put(roar / np.std(roar) * 0.07, gun_vt + 0.1, 1.0)

# --- footsteps: soft patter while racing (denser with more runners close to camera) ---------
step = int(0.05 * SR)
tick = lp_fast(rng.standard_normal(step), 1800) * env(step, 0.002, 0.015)
tick /= np.max(np.abs(tick))
v = gun_vt + 0.25
while v < D:
    if not in_replay(v):
        put(tick, v + rng.uniform(-0.01, 0.01), 0.07, rng.uniform(-0.5, 0.5))
    v += rng.uniform(0.04, 0.09)

# --- hammers: whoosh on every pass through the bottom of the swing --------------------------
for h in c['track']['hammers']:
    per = h['period']
    for k in range(-2, int(D / (per / 2)) + 2):
        # bottom of swing every half period; phase-aligned to hitAt (head crosses target lane there)
        vt_bottom = vt_of_st(h.get('hitAt', 0) + k * per / 2)
        if not (0 < vt_bottom < D) or in_replay(vt_bottom):
            continue
        dur = 0.6
        n = int(dur * SR)
        tt = np.arange(n) / SR
        w = bp_fast(rng.standard_normal(n), 180, 1400) * np.sin(np.pi * tt / dur) ** 2
        put(w / np.std(w) * 0.05, vt_bottom - dur / 2, 1.0, 0.3 if k % 2 else -0.3)

# --- the hit: thud + crowd "ohh" (live) and a deep slowed version in the replay -------------
for e in c['events']:
    if e['type'] != 'hammer_hit':
        continue
    v = vt_of_st(e['t'])
    n = int(0.8 * SR)
    tt = np.arange(n) / SR
    thud = np.sin(2 * np.pi * (70 * tt - 25 * tt ** 2)) * env(n, 0.002, 0.18) + 0.5 * lp_fast(rng.standard_normal(n), 900) * env(n, 0.001, 0.05)
    put(thud / np.max(np.abs(thud)), v, 0.8)
    n = int(1.8 * SR)
    tt = np.arange(n) / SR
    ohh = bp_fast(rng.standard_normal(n), 250, 900) * env(n, 0.12, 0.7)
    ohh *= 1 + 0.4 * np.sin(2 * np.pi * 4 * tt)
    put(ohh / np.std(ohh) * 0.09, v + 0.12, 1.0)
    if rp and rp['from'] <= e['t'] <= rp['to']:
        vr = rp['at'] + (e['t'] - rp['from']) / rp['factor']
        n = int(1.6 * SR)
        tt = np.arange(n) / SR
        slow = np.sin(2 * np.pi * (38 * tt - 6 * tt ** 2)) * env(n, 0.005, 0.5)
        put(slow, vr, 0.75)
        # slowed whoosh leading into the slowed hit
        n = int(1.4 * SR)
        tt = np.arange(n) / SR
        w = lp_fast(rng.standard_normal(n), 500) * (tt / tt[-1]) ** 2
        put(w / np.std(w) * 0.06, vr - 1.4, 1.0, 0.4)

# --- replay stinger (in) and out ------------------------------------------------------------
if rp:
    for v, up in ((rp['at'], False), (rp['at'] + rp_len, True)):
        n = int(0.5 * SR)
        tt = np.arange(n) / SR
        f = np.where(up, 300 + 2400 * tt / 0.5, 2700 - 2400 * tt / 0.5)
        s = np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.01, 0.2) * 0.3 + bp_fast(rng.standard_normal(n), 1500, 8000) * env(n, 0.002, 0.12) * 0.3
        put(s, v - 0.05, 0.5)

# --- text cards: soft hits; riser into the cliffhanger --------------------------------------
for tx in c['texts']:
    v = tx['from']
    if tx['kind'] in ('hook', 'cliff', 'next', 'lower'):
        n = int(1.2 * SR)
        tt = np.arange(n) / SR
        boom = np.sin(2 * np.pi * (55 * tt)) * env(n, 0.005, 0.4) + 0.3 * bp_fast(rng.standard_normal(n), 2000, 9000) * env(n, 0.001, 0.08)
        put(boom, v, 0.45)
    if tx['kind'] == 'cliff':
        n = int(1.5 * SR)
        tt = np.arange(n) / SR
        rise = bp_fast(rng.standard_normal(n), 400, 6000) * (tt / tt[-1]) ** 3
        put(rise / np.std(rise) * 0.05, v - 1.5, 1.0)
    if tx['kind'] in ('marks',):
        n = int(0.12 * SR)
        tt = np.arange(n) / SR
        put(np.sin(2 * np.pi * 880 * tt) * env(n, 0.003, 0.05), v, 0.12)

# --- music ----------------------------------------------------------------------------------
if a.music:
    m, sr = sf.read(a.music, always_2d=True)
    assert sr == SR
    m = m[:N]
    if len(m) < N:
        m = np.pad(m, ((0, N - len(m)), (0, 0)))
    duck = np.ones(N)
    for tx in c['texts']:
        if tx['kind'] in ('hook',):
            duck = np.where((t >= tx['from']) & (t < tx['to']), 0.75, duck)
    if rp:
        duck = np.where((t >= rp['at']) & (t < rp['at'] + rp_len), 0.45, duck)
    duck = lp_fast(duck, 4)
    pre = np.interp(t, [0, gun_vt - 0.6, gun_vt - 0.5, gun_vt, gun_vt + 0.05, D], [0.55, 0.55, 0.15, 0.15, 1.0, 1.0])
    L += m[:, 0] * 0.32 * duck * pre
    R += m[:, 1] * 0.32 * duck * pre

out = np.stack([L, R], 1)
pk = np.max(np.abs(out))
out = out / max(pk, 1e-9) * 0.89  # about -1 dBFS peak
fade = int(0.4 * SR)
out[-fade:] *= np.linspace(1, 0, fade)[:, None]
sf.write(a.out, out.astype(np.float32), SR, subtype='PCM_16')
print(f'wrote {a.out} · {D}s · peak normalised')
