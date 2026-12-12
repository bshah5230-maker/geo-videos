"""Author the tournament HUD's Lottie animations (our own vector work, no downloads).

    python3 tools/tournaments/lottie.py src/tournaments/lottie

Writes countdown_ring.json, banner_swipe.json, crown.json and counter_pulse.json (60 fps).
"""
import json
import os
import sys

out = sys.argv[1] if len(sys.argv) > 1 else 'src/tournaments/lottie'
os.makedirs(out, exist_ok=True)
GOLD = [1.0, 0.81, 0.29, 1]
WHITE = [1, 1, 1, 1]
CYAN = [0.3, 0.9, 1.0, 1]
EASE_O = {'x': [0.25], 'y': [1]}
EASE_I = {'x': [0.75], 'y': [0]}


def static(v):
    return {'a': 0, 'k': v}


def anim(keys):
    """keys: [(frame, value), ...]"""
    k = []
    for n, (t, v) in enumerate(keys):
        item = {'t': t, 's': v if isinstance(v, list) else [v]}
        if n < len(keys) - 1:
            item['o'] = EASE_I
            item['i'] = EASE_O
        k.append(item)
    return {'a': 1, 'k': k}


def tr(p=(0, 0), s=(100, 100), r=0, o=100):
    return {'ty': 'tr', 'p': static(list(p)), 'a': static([0, 0]), 's': static(list(s)), 'r': static(r), 'o': static(o)}


def layer(name, shapes, op, p, s=None, r=None, o=None, ind=1):
    ks = {'o': o or static(100), 'r': r or static(0), 'p': p if isinstance(p, dict) else static(list(p) + [0]),
          'a': static([0, 0, 0]), 's': s or static([100, 100, 100])}
    return {'ddd': 0, 'ind': ind, 'ty': 4, 'nm': name, 'sr': 1, 'ks': ks, 'ao': 0, 'shapes': shapes,
            'ip': 0, 'op': op, 'st': 0, 'bm': 0}


def group(items):
    return {'ty': 'gr', 'it': items + [tr()]}


def ellipse(w, h):
    return {'ty': 'el', 'p': static([0, 0]), 's': static([w, h])}


def rect(w, h, rnd=0, p=(0, 0)):
    return {'ty': 'rc', 'p': static(list(p)), 's': static([w, h]), 'r': static(rnd)}


def path(points, closed=True):
    z = [[0, 0]] * len(points)
    return {'ty': 'sh', 'ks': static({'c': closed, 'v': points, 'i': z, 'o': z})}


def fill(c, o=100):
    return {'ty': 'fl', 'c': static(c), 'o': static(o)}


def stroke(c, w, o=100):
    return {'ty': 'st', 'c': static(c), 'o': static(o), 'w': static(w), 'lc': 2, 'lj': 2}


def comp(name, w, h, op, layers):
    for i, l in enumerate(layers):
        l['ind'] = i + 1
    return {'v': '5.7.4', 'fr': 60, 'ip': 0, 'op': op, 'w': w, 'h': h, 'nm': name, 'ddd': 0, 'assets': [], 'layers': layers}


def save(name, data):
    with open(os.path.join(out, name + '.json'), 'w') as fh:
        json.dump(data, fh)
    print('wrote', name)


# 1. Countdown ring: a ring bursts outward and fades; inner disc pops (60 frames).
save('countdown_ring', comp('countdown_ring', 500, 500, 60, [
    layer('ring', [group([ellipse(300, 300), stroke(GOLD, 14)])], 60, (250, 250),
          s=anim([(0, [40, 40, 100]), (40, [150, 150, 100])]), o=anim([(0, 100), (45, 0)])),
    layer('disc', [group([ellipse(220, 220), fill([0.05, 0.07, 0.1, 1], 85)])], 60, (250, 250),
          s=anim([(0, [60, 60, 100]), (10, [108, 108, 100]), (18, [100, 100, 100])]), o=anim([(0, 0), (6, 100), (48, 100), (60, 0)])),
]))

# 2. Act banner: slanted bar sweeps in, holds, sweeps out (150 frames = 2.5 s).
BAR = [[-700, -70], [760, -70], [700, 70], [-760, 70]]
save('banner_swipe', comp('banner_swipe', 1700, 300, 150, [
    layer('accent', [group([path([[-720, 74], [740, 74], [730, 92], [-730, 92]]), fill(GOLD)])], 150,
          anim([(0, [-1800, 150, 0]), (16, [850, 150, 0]), (128, [850, 150, 0]), (146, [3400, 150, 0])])),
    layer('bar', [group([path(BAR), fill([0.04, 0.05, 0.08, 1], 92)])], 150,
          anim([(0, [-1800, 150, 0]), (12, [850, 150, 0]), (130, [850, 150, 0]), (148, [3400, 150, 0])])),
]))

# 3. Leader crown: bobbing crown with a pulsing glint (120-frame loop).
CROWN = [[-50, 30], [-56, -24], [-26, 4], [0, -38], [26, 4], [56, -24], [50, 30]]
save('crown', comp('crown', 200, 200, 120, [
    layer('glint', [group([path([[0, -18], [5, -5], [18, 0], [5, 5], [0, 18], [-5, 5], [-18, 0], [-5, -5]]), fill(WHITE)])], 120,
          (138, 56), s=anim([(0, [20, 20, 100]), (20, [110, 110, 100]), (40, [20, 20, 100]), (120, [20, 20, 100])])),
    layer('crown', [group([path(CROWN), fill(GOLD), stroke([0.45, 0.3, 0.05, 1], 5)])], 120,
          anim([(0, [100, 104, 0]), (60, [100, 94, 0]), (120, [100, 104, 0])]),
          r=anim([(0, -5), (60, 5), (120, -5)])),
]))

# 4. Counter pulse: cyan ring burst when the survivor count drops (36 frames).
save('counter_pulse', comp('counter_pulse', 300, 300, 36, [
    layer('ring', [group([ellipse(160, 160), stroke(CYAN, 10)])], 36, (150, 150),
          s=anim([(0, [50, 50, 100]), (30, [170, 170, 100])]), o=anim([(0, 100), (34, 0)])),
]))
