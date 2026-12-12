"""Original procedural music track (our own work, no samples), for episodes without a licensed track.

    python3 tools/tournaments/music.py <out.wav> --seconds 81 --bpm 120 --seed 7 [--sections 3,20,40,60,80]

Electronic 4/4: kick, clap, hats, bass and an arpeggio over i–VI–III–VII. Energy changes at the
section times (e.g. the act boundaries) so the music follows the video. Seeded = reproducible.
"""
import argparse
import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument('out')
ap.add_argument('--seconds', type=float, default=81)
ap.add_argument('--bpm', type=float, default=120)
ap.add_argument('--seed', type=int, default=7)
ap.add_argument('--sections', default='3,20,40,60,80')
a = ap.parse_args()

SR = 48000
N = int(a.seconds * SR)
rng = np.random.default_rng(a.seed)
beat = 60.0 / a.bpm
L = np.zeros(N)
R = np.zeros(N)
sections = [float(x) for x in a.sections.split(',')]


def section(t):
    """0 = intro/countdown, 1..4 = acts, 5 = after the last boundary (outro)."""
    k = 0
    for s in sections:
        if t >= s:
            k += 1
    return k


def add(sig, t, gain=1.0, pan=0.0):
    i = int(t * SR)
    if i >= N:
        return
    sig = sig[: N - i] * gain
    L[i:i + len(sig)] += sig * (1 - max(0, pan))
    R[i:i + len(sig)] += sig * (1 + min(0, pan))


def env(n, attack=0.002, decay=0.2):
    t = np.arange(n) / SR
    return np.minimum(1, t / attack) * np.exp(-t / decay)


def kick():
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    f = 42 + 80 * np.exp(-t / 0.03)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.001, 0.12)


def clap():
    n = int(0.25 * SR)
    x = rng.standard_normal(n)
    x = np.diff(np.concatenate([[0], x]))  # brighter
    return x * env(n, 0.001, 0.06) * 0.5


def hat(open_=False):
    n = int((0.18 if open_ else 0.05) * SR)
    x = rng.standard_normal(n)
    x = np.diff(np.concatenate([[0], x]))
    return x * env(n, 0.0005, 0.06 if open_ else 0.012) * 0.25


def tone(freq, dur, shape='saw', decay=0.25, harmonics=8):
    n = int(dur * SR)
    t = np.arange(n) / SR
    if shape == 'saw':
        y = sum(np.sin(2 * np.pi * freq * k * t) / k for k in range(1, harmonics + 1))
    elif shape == 'square':
        y = sum(np.sin(2 * np.pi * freq * k * t) / k for k in range(1, harmonics * 2, 2))
    else:
        y = np.sin(2 * np.pi * freq * t)
    return y * env(n, 0.003, decay)


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


# A minor: Am, F, C, G (i–VI–III–VII); roots and chord tones (MIDI)
CHORDS = [(45, [57, 60, 64]), (41, [53, 57, 60]), (48, [55, 60, 64]), (43, [55, 59, 62])]
bars = int(a.seconds / (4 * beat)) + 1
for bar in range(bars):
    t0 = bar * 4 * beat
    root, notes = CHORDS[bar % 4]
    for b in range(4):
        tb = t0 + b * beat
        s = section(tb)
        if tb >= a.seconds:
            break
        drums = s in (1, 2, 4)
        if s == 0:  # countdown: just a pulse
            add(tone(midi(root + 12), 0.4, 'sine', 0.3), tb, 0.25)
            continue
        if s == 5:  # outro: held chord
            if b == 0:
                for m in notes:
                    add(tone(midi(m), 3.5, 'saw', 1.4, 5), tb, 0.08)
            continue
        if drums or (s == 3 and b in (0, 2)):  # low-gravity act: half-time kick
            add(kick(), tb, 0.9 if s != 4 else 1.0)
        if s in (1, 2, 4) and b in (1, 3):
            add(clap(), tb, 0.55 if s != 4 else 0.7)
        for h in range(2):
            add(hat(open_=(h == 1 and s == 4)), tb + h * beat / 2, 0.6 if s != 3 else 0.35, pan=0.3)
        # Bass: 8th notes, octave jump on the off-beat
        for h in range(2):
            add(tone(midi(root + (12 if h else 0)), beat / 2 * 0.95, 'saw', 0.12 if s != 3 else 0.3, 6),
                tb + h * beat / 2, 0.22 if s != 3 else 0.16)
        # Arp: 16ths, brighter in the final act
        for q in range(4):
            m = notes[(b * 4 + q) % 3] + (12 if s == 4 and q % 2 else 0)
            add(tone(midi(m + 12), beat / 4 * 0.9, 'square' if s != 3 else 'sine', 0.08, 4), tb + q * beat / 4,
                0.07 if s != 3 else 0.09, pan=-0.35 if q % 2 else 0.35)

mix = np.stack([L, R], axis=1)
mix /= max(1e-9, np.abs(mix).max())
mix *= 0.89  # about -1 dBFS
sf.write(a.out, mix.astype(np.float32), SR, subtype='PCM_16')
print(f'wrote {a.out}: {a.seconds:.1f}s @ {a.bpm} bpm')
