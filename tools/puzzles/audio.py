"""Sound for puzzle episodes, synthesized (our own work, no samples).

    python3 tools/puzzles/audio.py <timeline.json> <simDir> <out.wav> [--music music.wav]

Cues from the timeline: whoosh (questions), pop (choices/cards), tick (3-2-1), start click,
rewind (replay), ding (right answer), coin (score). Physics sounds come from the simulation
events, placed wherever that sim time is on screen (live, slow-mo or replay): impact thuds sized
by the object, domino clacks pitched by domino size. Music is ducked under the countdown.
"""
import argparse
import json
import os

import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument('timeline')
ap.add_argument('simdir')
ap.add_argument('out')
ap.add_argument('--music')
a = ap.parse_args()
tl = json.load(open(a.timeline))
SR = 48000
D = tl['duration']
N = int(D * SR)
rng = np.random.default_rng(5)
L = np.zeros(N)
R = np.zeros(N)
t_all = np.arange(N) / SR


def put(sig, vt, gain=1.0, pan=0.0):
    i = int(vt * SR)
    if i >= N or i + len(sig) <= 0:
        return
    s = sig[max(0, -i):]
    i = max(0, i)
    n = min(len(s), N - i)
    L[i:i + n] += s[:n] * gain * (1 - max(0, pan))
    R[i:i + n] += s[:n] * gain * (1 + min(0, pan))


def env(n, attack, decay):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-np.maximum(0, t - attack) / decay)


def band(x, lo, hi):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= (1 / np.sqrt(1 + (f / hi) ** 4)) * (1 / np.sqrt(1 + (lo / np.maximum(f, 1)) ** 4))
    return np.fft.irfft(X, len(x))


def tone(freqs, dur, decay, attack=0.004):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = sum(np.sin(2 * np.pi * f * t) * w for f, w in freqs)
    return s * env(n, attack, decay)


def whoosh(dur=0.55, rev=False):
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = band(rng.standard_normal(n), 300, 4000)
    shape = np.sin(np.pi * t / dur) ** 2
    if rev:
        shape = (t / dur) ** 2
    return x / np.std(x) * shape * 0.12


def pop():
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    f = 900 * np.exp(-t * 18) + 380
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.002, 0.035) * 0.5


def tick():
    n = int(0.09 * SR)
    x = band(rng.standard_normal(n), 2500, 9000) * env(n, 0.0005, 0.012)
    return x / np.max(np.abs(x)) * 0.5 + tone([(1800, 0.25)], 0.09, 0.02)


def ding():
    return tone([(1318.5, 0.5), (1975.5, 0.28), (2637, 0.12)], 1.6, 0.5)


def coin():
    a_ = tone([(987.8, 0.4)], 0.09, 0.05)
    b_ = tone([(1318.5, 0.45), (2637, 0.1)], 0.7, 0.22)
    out = np.zeros(len(a_) + len(b_))
    out[:len(a_)] += a_
    out[int(0.075 * SR):int(0.075 * SR) + len(b_)] += b_
    return out


def click():
    n = int(0.05 * SR)
    return band(rng.standard_normal(n), 800, 5000) * env(n, 0.0005, 0.01) * 0.6


def thud(size):
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    f0 = 140 / (1 + 1.5 * size)
    body = np.sin(2 * np.pi * (f0 + 40) * t - 30 * t) * env(n, 0.002, 0.08 + 0.12 * min(1, size))
    knock = band(rng.standard_normal(n), 200, 2200) * env(n, 0.001, 0.02)
    s = body + 0.4 * knock / max(1e-9, np.max(np.abs(knock)))
    return s / np.max(np.abs(s))


def clack(size):
    # wooden domino clack: higher and shorter for small dominoes
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    f = 2600 / (1 + 4 * size) + 180
    s = np.sin(2 * np.pi * f * t) * env(n, 0.0008, 0.015 + 0.05 * min(1, size))
    s += 0.5 * band(rng.standard_normal(n), f * 0.7, f * 3) * env(n, 0.0005, 0.01)
    return s / np.max(np.abs(s))


def hit():
    # frame-1 impact: deep thud + short whoosh tail
    a = thud(1.5)
    b = whoosh(0.35)
    n = max(len(a), len(b))
    s = np.zeros(n)
    s[: len(a)] += a
    s[: len(b)] += 0.6 * b / max(1e-9, np.max(np.abs(b)))
    return s / np.max(np.abs(s))


def pullback(dur=1.2):
    # camera pull-back whoosh: hits on its first frame, then sweeps away
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = band(rng.standard_normal(n), 250, 5000)
    shape = np.minimum(1.0, t / 0.015) * (1 - t / dur) ** 1.6
    return x / np.std(x) * shape * 0.16


CUES = {'pullback': pullback, 'riser': lambda: whoosh(0.5, True), 'hit': hit, 'whoosh': lambda: whoosh(), 'pop': pop, 'tick': tick, 'ding': ding, 'coin': coin, 'start': click, 'rewind': lambda: whoosh(0.5, True)}
GAIN = {'pullback': 1.3, 'riser': 0.9, 'hit': 1.0, 'whoosh': 0.9, 'pop': 0.55, 'tick': 0.7, 'ding': 0.5, 'coin': 0.5, 'start': 0.8, 'rewind': 0.8}
for c in tl['sfx']:
    put(CUES[c['type']](), c['t'], GAIN[c['type']] * c.get('gain', 1.0), rng.uniform(-0.2, 0.2))

# physics events → video time, for every stretch of video showing that sim (live or replay)
sims = {p['id']: json.load(open(os.path.join(a.simdir, p['id'] + '.json'))) for p in tl['puzzles']}
for m in tl['simMaps']:
    pts = m['pts']
    if pts[0][1] == pts[-1][1]:
        continue  # frozen sim: no sounds
    sim = sims[m['puzzle']]
    for k in range(1, len(pts)):
        (v0, s0), (v1, s1) = pts[k - 1], pts[k]
        if s1 <= s0:
            continue
        rate = (v1 - v0) / (s1 - s0)  # video seconds per sim second (2 = half speed)
        for e in sim['events']:
            if not (s0 <= e['t'] < s1):
                continue
            vt = v0 + (e['t'] - s0) * rate
            size = e.get('size', 1.0)
            if e['type'] == 'impact':
                s = thud(size if sim['sim'] == 'domino-grow' else 0.3 * size)
                g = 0.9 if sim['sim'] == 'domino-grow' else 0.5
                put(s, vt, g * min(1.0, 0.35 + 0.4 * size), 0.0)
            elif e['type'] == 'hit':
                put(clack(size), vt, 0.35 + 0.35 * min(1, size), rng.uniform(-0.3, 0.3))
            elif e['type'] == 'finish':
                put(click(), vt, 0.35)

# music: our own track, ducked under the countdown
if a.music:
    m, sr = sf.read(a.music, always_2d=True)
    assert sr == SR
    m = m[:N]
    if len(m) < N:
        m = np.pad(m, ((0, N - len(m)), (0, 0)))
    duck = np.ones(N)
    for s in tl['segments']:
        if s['kind'] == 'pause':
            duck = np.where((t_all >= s['from']) & (t_all < s['to']), 0.35, duck)
        if s['kind'] in ('reveal', 'replay'):
            duck = np.where((t_all >= s['from']) & (t_all < s['to']), 0.65, duck)
    k = int(0.15 * SR)
    duck = np.convolve(duck, np.ones(k) / k, mode='same')
    L += m[:, 0] * 0.28 * duck
    R += m[:, 1] * 0.28 * duck

out = np.stack([L, R], 1)
# loudness: bring the mix to about -18 dBFS RMS, then a soft limiter keeps peaks under -1 dBFS
rms = np.sqrt(np.mean(out ** 2))
out = out * (10 ** (-18 / 20) / max(rms, 1e-9))
out = np.tanh(out / 0.66) * 0.66  # ≈ −3.6 dBFS ceiling: AAC + 48 kHz resampling add ~1.5 dB, final true peak stays under −1 dB
# a seamless loop must not dip to silence at the loop point: tiny de-click fade only
loops = any(sg.get('kind') == 'loopback' for sg in tl.get('segments', []))
fade = int((0.03 if loops else 0.6) * SR)
out[-fade:] *= np.linspace(1, 0, fade)[:, None]
sf.write(a.out, out.astype(np.float32), SR, subtype='PCM_16')
print(f'wrote {a.out} · {D:.2f}s')
