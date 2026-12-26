# Contact check (generic tool, no story content): renders a shot tiny and fast with the engine's contact probe on,
# and reports every frame where characters, ropes or moving props go inside each other (or below the floor). Also: a hand must touch anything a character is using (props with "touch" times), and props with "rest" times must not hover.
# Usage: python3 contact_check.py --bundle B --props shot.json --frames a-b [--out report.json]
import argparse, json, os, re, subprocess, sys

CH = os.environ.get('INK_CHROME') or ('/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell'
      if os.path.exists('/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell') else None)
ENGINE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

def check(bundle, props, frames, work='/tmp/contact_work'):
    os.makedirs(work, exist_ok=True)
    p = dict(props, w=96, h=54, contactCheck=True, outline=False); p['pass'] = 'depth'
    pf = f'{work}/props.json'; json.dump(p, open(pf, 'w'))
    cmd = ['npx', 'remotion', 'render', bundle, 'InkScene', f'{work}/frames', '--sequence', '--image-format=jpeg', f'--props={pf}',
           f'--frames={frames}', '--concurrency=1', '--log=verbose', '--gl=swangle', '--timeout=240000'] + ([f'--browser-executable={CH}'] if CH else [])
    r = subprocess.run(cmd, cwd=ENGINE, capture_output=True, text=True)
    out = {}
    for line in (r.stdout + r.stderr).splitlines():
        m = re.search(r'CONTACT (\{.*\})', line)
        if m:
            d = json.loads(m.group(1)); out[d['f']] = d['hits']   # the last log of a frame wins (final state of that frame)
    if r.returncode != 0 and not out: raise RuntimeError(r.stderr[-2000:])
    return out

def ranges(per_frame, fps):
    """Group frames with the same pair into time ranges."""
    pairs = {}
    for f in sorted(per_frame):
        for a, b, n in per_frame[f]:
            pairs.setdefault((a, b), []).append((f, n))
    res = []
    for (a, b), lst in pairs.items():
        start, prev, worst = lst[0][0], lst[0][0], lst[0][1]
        for f, n in lst[1:] + [(None, 0)]:
            if f is not None and f == prev + 1: prev, worst = f, max(worst, n); continue
            res.append({'a': a, 'b': b, 'from_s': round(start / fps, 2), 'to_s': round((prev + 1) / fps, 2), 'frames': prev - start + 1, 'worst_points': worst})
            if f is not None: start, prev, worst = f, f, n
    return sorted(res, key=lambda r: r['from_s'])

if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--bundle'); ap.add_argument('--props'); ap.add_argument('--frames'); ap.add_argument('--out', default=None); ap.add_argument('--work', default='/tmp/contact_work')
    A = ap.parse_args()
    props = json.load(open(A.props))
    per = check(A.bundle, props, A.frames, A.work)
    rep = {'frames_checked': len(per), 'problems': ranges(per, props.get('fps', 24))}
    if A.out: json.dump(rep, open(A.out, 'w'), indent=1)
    print(json.dumps(rep, indent=1))
