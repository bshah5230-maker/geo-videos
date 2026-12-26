# Anchor track (generic tool): renders a shot tiny with the contact probe on and writes where every named anchor
# (hands, hooks, ...) is on each frame (and each character's box under _boxes), so props can be keyed to follow a hand exactly.
# Usage: python3 anchor_track.py --bundle B --props shot.json --frames a-b --out anchors.json [--work DIR]
import argparse, json, os, re, subprocess
CH = os.environ.get('INK_CHROME') or ('/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
      if os.path.exists('/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell') else None)
ENGINE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
def track(bundle, props, frames, work):
    os.makedirs(work, exist_ok=True)
    p = dict(props, w=96, h=54, contactCheck=True, outline=False); p['pass'] = 'depth'
    pf = f'{work}/props.json'; json.dump(p, open(pf, 'w'))
    cmd = ['npx', 'remotion', 'render', bundle, 'InkScene', f'{work}/frames', '--sequence', '--image-format=jpeg', f'--props={pf}',
           f'--frames={frames}', '--concurrency=1', '--log=verbose', '--gl=swangle', '--timeout=240000'] + ([f'--browser-executable={CH}'] if CH else [])
    r = subprocess.run(cmd, cwd=ENGINE, capture_output=True, text=True)
    out = {}
    for line in (r.stdout + r.stderr).splitlines():
        m = re.search(r'CONTACT (\{.*\})', line)
        if m: d = json.loads(m.group(1)); out[d['f']] = dict(d['anchors'], _boxes=d.get('boxes', {}))
    return out
if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--bundle'); ap.add_argument('--props'); ap.add_argument('--frames'); ap.add_argument('--out'); ap.add_argument('--work', default='/tmp/anchor_work')
    a = ap.parse_args()
    res = track(a.bundle, json.load(open(a.props)), a.frames, a.work)
    json.dump(res, open(a.out, 'w')); print(len(res), 'frames')
