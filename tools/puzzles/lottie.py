"""Author the puzzle overlay Lottie animations (our own vector work, no downloads).

    python3 tools/puzzles/lottie.py src/puzzles/lottie

check.json: green disc pops in and a white tick draws on (trim path), 60 frames @ 60 fps.
coin.json:  gold coin flips in (scale X), glints and bounces, 72 frames @ 60 fps.
"""
import json
import os
import sys

out = sys.argv[1] if len(sys.argv) > 1 else 'src/puzzles/lottie'
os.makedirs(out, exist_ok=True)
EI = {'x': [0.25], 'y': [1]}
EO = {'x': [0.75], 'y': [0]}


def static(v):
    return {'a': 0, 'k': v}


def anim(keys):
    k = []
    for n, (t, v) in enumerate(keys):
        item = {'t': t, 's': v if isinstance(v, list) else [v]}
        if n < len(keys) - 1:
            item['o'] = EO
            item['i'] = EI
        k.append(item)
    return {'a': 1, 'k': k}


def tr():
    return {'ty': 'tr', 'p': static([0, 0]), 'a': static([0, 0]), 's': static([100, 100]), 'r': static(0), 'o': static(100)}


def group(items):
    return {'ty': 'gr', 'it': items + [tr()]}


def ellipse(w, h):
    return {'ty': 'el', 'p': static([0, 0]), 's': static([w, h])}


def path(points, closed=False):
    z = [[0, 0]] * len(points)
    return {'ty': 'sh', 'ks': static({'c': closed, 'v': points, 'i': z, 'o': z})}


def fill(c):
    return {'ty': 'fl', 'c': static(c), 'o': static(100)}


def stroke(c, w):
    return {'ty': 'st', 'c': static(c), 'o': static(100), 'w': static(w), 'lc': 2, 'lj': 2}


def trim(end):
    return {'ty': 'tm', 's': static(0), 'e': end, 'o': static(0), 'm': 1}


def layer(name, shapes, op, p, s=None, r=None, o=None):
    ks = {'o': o or static(100), 'r': r or static(0), 'p': static(list(p) + [0]), 'a': static([0, 0, 0]), 's': s or static([100, 100, 100])}
    return {'ddd': 0, 'ind': 1, 'ty': 4, 'nm': name, 'sr': 1, 'ks': ks, 'ao': 0, 'shapes': shapes, 'ip': 0, 'op': op, 'st': 0, 'bm': 0}


def comp(name, w, h, op, layers):
    for i, l in enumerate(layers):
        l['ind'] = i + 1
    return {'v': '5.7.4', 'fr': 60, 'ip': 0, 'op': op, 'w': w, 'h': h, 'nm': name, 'ddd': 0, 'assets': [], 'layers': layers}


def save(name, data):
    with open(os.path.join(out, name + '.json'), 'w') as fh:
        json.dump(data, fh)
    print('wrote', name)


GREEN = [0.13, 0.72, 0.39, 1]
WHITE = [1, 1, 1, 1]
GOLD = [1.0, 0.78, 0.18, 1]
GOLD_D = [0.85, 0.55, 0.05, 1]

save('check', comp('check', 300, 300, 60, [
    layer('tick', [group([path([[-52, 2], [-14, 40], [58, -38]]), stroke(WHITE, 26), trim(anim([(8, 0), (26, 100)]))])], 60, (150, 150)),
    layer('disc', [group([ellipse(220, 220), fill(GREEN)])], 60, (150, 150), s=anim([(0, [0, 0, 100]), (10, [115, 115, 100]), (18, [100, 100, 100])])),
    layer('halo', [group([ellipse(220, 220), stroke(GREEN, 10)])], 60, (150, 150), s=anim([(4, [100, 100, 100]), (40, [150, 150, 100])]), o=anim([(4, 90), (40, 0)])),
]))

save('coin', comp('coin', 300, 300, 72, [
    layer('glint', [group([path([[0, -22], [6, -6], [22, 0], [6, 6], [0, 22], [-6, 6], [-22, 0], [-6, -6]], True), fill(WHITE)])], 72, (196, 98),
          s=anim([(24, [0, 0, 100]), (34, [120, 120, 100]), (46, [0, 0, 100])])),
    layer('mark', [group([path([[-14, -30], [14, -30], [14, 30], [-14, 30]], True), fill(GOLD_D)])], 72, (150, 150),
          s=anim([(0, [0, 100, 100]), (8, [100, 100, 100]), (14, [-100, 100, 100]), (20, [100, 100, 100])])),
    layer('rim', [group([ellipse(150, 150), fill(GOLD), stroke(GOLD_D, 12)])], 72, (150, 150),
          s=anim([(0, [0, 100, 100]), (8, [100, 100, 100]), (14, [-100, 100, 100]), (20, [100, 100, 100]), (26, [110, 110, 100]), (32, [100, 100, 100])])),
]))
