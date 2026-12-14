"""Thumbnails from our own 3D scenes.

    python3 tools/puzzles/thumbs.py <thumbs.json> <out dir>

thumbs.json (lives with the episode, in the private repo) lists versions. Each version renders one
puzzle at a sim time from a chosen camera (scene only: no overlay, dimmed grid, darker studio),
then adds at most a few big words, arrows and marks with cairo. World points (arrows, marks) are
projected with the same camera, so arrows land exactly on the objects.

Writes <id>.jpg (1280x720, < 2 MB) per version and preview_phone.jpg (all versions at 320 px wide,
the size they get in a phone feed) for review.
"""
import json
import math
import os
import subprocess
import sys

import cairo
from PIL import Image

W, H = 1920, 1080  # render size; delivered at 1280x720
FONT = os.environ.get('THUMB_FONT', '/tmp/fonts/Anton.ttf')
BROWSER = os.environ.get('REMOTION_BROWSER', '/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell')
BUNDLE = os.environ.get('THUMB_BUNDLE', '/tmp/pbundle')


def basis(cam):
    p, t = cam['pos'], cam['target']
    f = [t[i] - p[i] for i in range(3)]
    n = math.sqrt(sum(x * x for x in f))
    f = [x / n for x in f]
    r = [f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]  # f x up(0,1,0)
    n = math.sqrt(sum(x * x for x in r))
    r = [x / n for x in r]
    u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
    return f, r, u


def project(cam, q):
    f, r, u = basis(cam)
    v = [q[i] - cam['pos'][i] for i in range(3)]
    z = sum(v[i] * f[i] for i in range(3))
    tan = math.tan(math.radians(cam.get('fov', 40)) / 2)
    x = sum(v[i] * r[i] for i in range(3)) / (z * tan * W / H)
    y = sum(v[i] * u[i] for i in range(3)) / (z * tan)
    return (W / 2 * (1 + x), H / 2 * (1 - y))


def render_scene(v, path):
    props = {'data': v['data'], 'fps': 30, 'durationSec': 10, 'fx': True, 'width': W, 'height': H,
             'thumb': {k: v[k] for k in ('puzzle', 'st', 'cam', 'gridAlpha', 'trails', 'top', 'horizon', 'floor', 'exposure', 'hideShapes') if k in v}}
    subprocess.run(['npx', 'remotion', 'still', BUNDLE, 'PredictPhysics', path, '--frame=0', f'--props={json.dumps(props)}',
                    '--image-format=png', '--log=error', f'--browser-executable={BROWSER}', '--timeout=120000', '--gl=swangle'],
                   check=True, cwd=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def font(ctx, size):
    face = cairo.ToyFontFace('Anton')
    ctx.set_font_face(face)
    ctx.set_font_size(size)


def load_face():
    # cairo can't open a TTF directly without freetype bindings; draw text via PIL instead (see text())
    return None


def arrow(ctx, a, b, color, width=34, head=70):
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    tip = b
    base = (b[0] - head * math.cos(ang), b[1] - head * math.sin(ang))
    for col, w, h in (('#0b0a1e', width + 16, head + 14), (color, width, head)):
        ctx.set_source_rgb(*hexrgb(col))
        ctx.set_line_width(w)
        ctx.set_line_cap(cairo.LINE_CAP_ROUND)
        ctx.move_to(*a)
        ctx.line_to(*base)
        ctx.stroke()
        ctx.move_to(*tip)
        for s in (1, -1):
            ctx.line_to(tip[0] - h * math.cos(ang + s * 0.5), tip[1] - h * math.sin(ang + s * 0.5))
        ctx.close_path()
        ctx.fill()


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def text(img, s, center, size, box=True, fill='#ffffff', box_col=(11, 10, 30, 235), outline=0, rotate=0):
    from PIL import ImageDraw, ImageFont
    f = ImageFont.truetype(FONT, size)
    d = ImageDraw.Draw(img)
    l, t, r, b = d.textbbox((0, 0), s, font=f)
    tw, th = r - l, b - t
    x, y = center[0] - tw / 2 - l, center[1] - th / 2 - t
    if box:
        pad = size * 0.22
        d.rounded_rectangle((x + l - pad, y + t - pad * 0.8, x + r + pad, y + b + pad * 0.8), radius=size * 0.18, fill=box_col)
    d.text((x, y), s, font=f, fill=fill, stroke_width=outline, stroke_fill='#0b0a1e')


def compose(v, scene_png, out_jpg):
    img = Image.open(scene_png).convert('RGB')
    surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, W, H)
    ctx = cairo.Context(surf)
    for a in v.get('arrows', []):
        p0 = a['from2d'] if 'from2d' in a else project(v['cam'], a['from'])
        p1 = project(v['cam'], a['to'])
        if 'shorten' in a:  # stop short of the target
            dx, dy = p1[0] - p0[0], p1[1] - p0[1]
            n = math.hypot(dx, dy)
            p1 = (p1[0] - dx / n * a['shorten'], p1[1] - dy / n * a['shorten'])
        if 'start' in a:
            dx, dy = p1[0] - p0[0], p1[1] - p0[1]
            n = math.hypot(dx, dy)
            p0 = (p0[0] + dx / n * a['start'], p0[1] + dy / n * a['start'])
        arrow(ctx, p0, p1, a.get('color', '#ffffff'))
    buf = Image.frombuffer('RGBA', (W, H), bytes(surf.get_data()), 'raw', 'BGRA', 0, 1)
    img.paste(buf, (0, 0), buf)
    for m in v.get('marks', []):  # big glyphs / labels anchored to world points or screen points
        c = project(v['cam'], m['at']) if 'at' in m else m['xy']
        text(img, m['text'], c, m['size'], box=m.get('box', False), fill=m.get('fill', '#ffffff'), outline=m.get('outline', 10))
    for t in v.get('text', []):
        text(img, t['text'], t['xy'], t['size'], box=True, fill=t.get('fill', '#ffffff'))
    img = img.resize((1280, 720), Image.LANCZOS)
    img.save(out_jpg, quality=92)
    return img


def main():
    spec = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    thumbs = []
    for v in spec['versions']:
        scene = os.path.join(out, f"{v['id']}_scene.png")
        if not (os.path.exists(scene) and os.environ.get('THUMB_REUSE')):
            render_scene(v, scene)
        jpg = os.path.join(out, f"{v['id']}.jpg")
        thumbs.append(compose(v, scene, jpg))
        kb = os.path.getsize(jpg) / 1024
        print(f"{v['id']}: {jpg} {kb:.0f} KB {'OK' if kb < 2048 else 'TOO BIG'}")
    # phone-size preview: each thumbnail at 320 px wide, side by side
    pw = 320
    ph = 180
    pv = Image.new('RGB', (len(thumbs) * (pw + 20) + 20, ph + 40), '#ffffff')
    for i, t in enumerate(thumbs):
        pv.paste(t.resize((pw, ph), Image.LANCZOS), (20 + i * (pw + 20), 20))
    pv.save(os.path.join(out, 'preview_phone.jpg'), quality=92)


if __name__ == '__main__':
    main()
