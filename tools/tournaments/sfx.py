"""Synthesize the SFX track for a tournament episode from events.json (video times).

    python3 tools/tournaments/sfx.py <events.json> <sfx.wav> --seconds 80

Everything is generated here (no samples): ticks, GO horn, thuds, boings, buzzers, stomps,
whooshes and a win cue. Hits inside a slow-mo window are pitched down. FFmpeg mixes this
track with the music afterwards (see build.mjs).
"""
import argparse
import json

import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument('events')
ap.add_argument('out')
ap.add_argument('--seconds', type=float, default=80)
ap.add_argument('--seed', type=int, default=1)
a = ap.parse_args()

SR = 48000
N = int(a.seconds * SR)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(a.seed)
data = json.load(open(a.events))
events = data['events']
acts = data['acts']
slow_windows = []
for m in acts:
    s, e = m['slow']['s'], m['slow']['e']
    vs = m['v0'] + (s - m['s0'])
    slow_windows.append((vs, vs + (e - s) / data['slowFactor']))


def in_slow(vt):
    return any(s <= vt <= e for s, e in slow_windows)


def put(sig, vt, gain=1.0, pan=0.0):
    i = int(vt * SR)
    if i < 0 or i >= N:
        return
    sig = sig[: N - i] * gain
    L[i:i + len(sig)] += sig * (1 - max(0, pan))
    R[i:i + len(sig)] += sig * (1 + min(0, pan))


def env(n, attack, decay):
    t = np.arange(n) / SR
    return np.minimum(1, t / max(attack, 1e-4)) * np.exp(-t / decay)


def sweep(f0, f1, dur, shape='sine', decay=0.2, vib=0.0):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f0 * (f1 / f0) ** (t / dur) * (1 + vib * np.sin(2 * np.pi * 18 * t))
    ph = 2 * np.pi * np.cumsum(f) / SR
    y = np.sin(ph) if shape == 'sine' else np.sign(np.sin(ph)) * 0.6
    return y * env(n, 0.002, decay)


def noise(dur, decay, bright=False):
    n = int(dur * SR)
    x = rng.standard_normal(n)
    if bright:
        x = np.diff(np.concatenate([[0], x]))
    else:
        x = np.convolve(x, np.ones(24) / 24, mode='same')
    return x * env(n, 0.001, decay)


def mix2(*parts):
    n = max(len(x) for x in parts)
    out = np.zeros(n)
    for x in parts:
        out[:len(x)] += x
    return out


def tick():
    return sweep(1800, 1700, 0.05, decay=0.015)


def horn():
    return mix2(sweep(220, 220, 0.7, 'square', 0.5), sweep(330, 330, 0.7, 'square', 0.5)) * 0.5


def thud(intensity, slow):
    k = min(1.0, 0.35 + intensity * 0.12)
    p = 0.6 if slow else 1.0
    return mix2(sweep(90 * p, 38 * p, 0.35 / p, decay=0.12 / p), noise(0.12, 0.03) * 0.4) * k


def boing(slow):
    p = 0.7 if slow else 1.0
    return sweep(220 * p, 520 * p, 0.28, decay=0.16, vib=0.06) * 0.35


def buzzer():
    return sweep(110, 104, 0.45, 'square', 0.35) * 0.55


def stomp():
    return mix2(sweep(60, 28, 0.9, decay=0.35) * 1.1, noise(0.5, 0.18) * 0.5)


def whoosh():
    n = int(0.6 * SR)
    x = noise(0.6, 0.6, bright=True)
    shape = np.sin(np.linspace(0, np.pi, n)) ** 2
    return x * shape * 0.35


def win_cue():
    notes = [523.25, 659.25, 783.99, 1046.5]
    out = np.zeros(int(1.6 * SR))
    for k, f in enumerate(notes):
        s = sweep(f, f, 1.2 - k * 0.1, decay=0.5) * 0.4
        i = int(k * 0.11 * SR)
        out[i:i + len(s)] += s[: len(out) - i]
    return out


last = {}


def rate_ok(key, vt, gap):
    if vt - last.get(key, -9) < gap:
        return False
    last[key] = vt
    return True


counts = {}
for e in events:
    vt, ty = e['vt'], e['type']
    pan = float(np.clip(((e.get('racer') or 0) % 8 - 3.5) / 6, -0.6, 0.6))
    slow = in_slow(vt)
    played = True
    if ty == 'countdown':
        put(tick(), vt, 0.9)
    elif ty == 'go':
        put(horn(), vt, 0.8)
    elif ty == 'act_start' and e.get('act', 0) > 0:
        put(whoosh(), vt - 0.3, 0.9)
    elif ty == 'knock' and rate_ok('knock', vt, 0.08):
        put(thud(e.get('intensity', 1), slow), vt, 0.9, pan)
    elif ty == 'jump' and not e.get('stuck') and rate_ok('jump', vt, 0.12):
        put(boing(slow), vt, 0.5, pan)
    elif ty == 'eliminated' and rate_ok('elim', vt, 0.25):
        put(buzzer(), vt, 0.8)
    elif ty == 'stomp':
        put(stomp(), vt, 0.9)
    elif ty == 'lead' and rate_ok('lead', vt, 0.6):
        put(tick(), vt, 0.35)
    elif ty == 'winner':
        pass
    elif ty == 'finish' and e.get('place') == 1:
        put(win_cue(), vt, 0.9)
    else:
        played = False
    if played:
        counts[ty] = counts.get(ty, 0) + 1

mix = np.stack([L, R], axis=1)
peak = np.abs(mix).max()
mix = np.tanh(mix / max(peak, 1e-9) * 1.4) * 0.8  # soft limiter
sf.write(a.out, mix.astype(np.float32), SR, subtype='PCM_16')
print('sfx:', ', '.join(f'{k} {v}' for k, v in sorted(counts.items())))
