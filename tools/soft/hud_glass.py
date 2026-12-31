#!/usr/bin/env python3
"""Frosted-glass HUD over a finished frame: small rounded glass panels (blur of the picture behind, a soft white tint,
a soft shadow, a thin bright rim). Three pieces, each optional:
  ring      a countdown ring, value 0..1 (how much time is left)
  switch    a two-state switch, label "ON" / "OFF"
  dist      a distance meter: value in metres, a bar from a start icon to an end mark, red when warn is set
Usage: hud_glass.py in.png out.png hud.json     (hud.json: {"ring":0.97,"switch":"OFF","dist_m":9.5,"dist_max":9.5,
       "dist_warn":false,"ring_pos":[x,y],"switch_pos":[x,y],"dist_pos":[x,y],"scale":1.0,"tint":"#bfe8ff"})"""
import json, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = next((f for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf') if __import__('os').path.exists(f)), None)
def font(px): return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()
def hexc(h, a=255): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

def glass(base, box, r, tint):
    """frosted panel: blurred backdrop + tint + soft shadow + rim, drawn into base (RGBA)."""
    x0, y0, x1, y1 = box; W, H = base.size
    sh = Image.new('L', base.size, 0); ImageDraw.Draw(sh).rounded_rectangle((x0 + 4, y0 + 10, x1 + 4, y1 + 14), r, fill=120)
    sh = sh.filter(ImageFilter.GaussianBlur(16)); base.paste(Image.new('RGBA', base.size, (10, 20, 50, 255)), (0, 0), sh.point(lambda v: int(v * 0.55)))
    m = Image.new('L', base.size, 0); ImageDraw.Draw(m).rounded_rectangle(box, r, fill=255)
    blur = base.filter(ImageFilter.GaussianBlur(18)); base.paste(blur, (0, 0), m)
    ov = Image.new('RGBA', base.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    d.rounded_rectangle(box, r, fill=hexc(tint, 70))
    d.rounded_rectangle((x0, y0, x1, y0 + (y1 - y0) * 0.45), r, fill=(255, 255, 255, 26))   # top sheen
    d.rounded_rectangle(box, r, outline=(255, 255, 255, 150), width=2)
    base.alpha_composite(ov)

def ring(base, c, s, v, tint):
    R = int(54 * s); pad = int(18 * s); x, y = c
    glass(base, (x - R - pad, y - R - pad, x + R + pad, y + R + pad), int(30 * s), tint)
    ov = Image.new('RGBA', base.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov); w = max(6, int(11 * s))
    d.ellipse((x - R, y - R, x + R, y + R), outline=(255, 255, 255, 60), width=w)
    col = (120, 220, 255, 255) if v > 0.3 else (255, 120, 90, 255)
    if v > 0: d.arc((x - R, y - R, x + R, y + R), -90, -90 + 360 * v, fill=col, width=w)
    gl = ov.filter(ImageFilter.GaussianBlur(6 * s)); base.alpha_composite(gl); base.alpha_composite(ov)
    d2 = ImageDraw.Draw(base); t = str(int(round(v * 10))); f = font(int(46 * s))
    d2.text((x, y + 2 * s), t, font=f, fill=(255, 255, 255, 240), anchor='mm')

def switch(base, c, s, state, tint):
    x, y = c; w, h = int(150 * s), int(64 * s)
    glass(base, (x - w // 2 - int(14 * s), y - h // 2 - int(12 * s), x + w // 2 + int(14 * s), y + h // 2 + int(12 * s)), int(28 * s), tint)
    ov = Image.new('RGBA', base.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov); on = state.upper() == 'ON'
    track = (255, 200, 90, 200) if on else (70, 170, 255, 190)
    d.rounded_rectangle((x - w // 2, y - h // 2, x + w // 2, y + h // 2), h // 2, fill=track)
    kx = x + w // 2 - h // 2 if on else x - w // 2 + h // 2
    d.ellipse((kx - h // 2 + 5, y - h // 2 + 5, kx + h // 2 - 5, y + h // 2 - 5), fill=(255, 255, 255, 250))
    base.alpha_composite(ov.filter(ImageFilter.GaussianBlur(5 * s))); base.alpha_composite(ov)
    tx = x - w // 2 + int(48 * s) if on else x + w // 2 - int(44 * s)
    ImageDraw.Draw(base).text((tx, y + 1), 'ON' if on else 'OFF', font=font(int(26 * s)), fill=(255, 255, 255, 245), anchor='mm')

def dist(base, c, s, m, mmax, warn, tint):
    x, y = c; w, h = int(360 * s), int(76 * s)
    glass(base, (x - w // 2, y - h // 2, x + w // 2, y + h // 2), int(30 * s), tint)
    d = ImageDraw.Draw(base); col = (255, 90, 70, 255) if warn else (255, 255, 255, 240)
    bx0, bx1, by = x - w // 2 + int(70 * s), x + w // 2 - int(110 * s), y
    # a tiny start icon, the bar shrinking toward the end mark
    hx = bx0 - int(36 * s); hs = int(13 * s)
    d.rectangle((hx - hs, by - hs * 0.4, hx + hs, by + hs), fill=col); d.polygon([(hx - hs - 4, by - hs * 0.4), (hx, by - hs * 1.4), (hx + hs + 4, by - hs * 0.4)], fill=col)
    d.rounded_rectangle((bx0, by - 5 * s, bx1, by + 5 * s), int(5 * s), fill=(255, 255, 255, 70))
    f = max(0.0, min(1.0, m / max(mmax, 1e-6)))
    d.rounded_rectangle((bx0, by - 5 * s, bx0 + (bx1 - bx0) * f, by + 5 * s), int(5 * s), fill=col)
    d.line((bx1 + 4, by - 16 * s, bx1 + 4, by + 16 * s), fill=col, width=max(3, int(4 * s)))   # the edge
    d.text((x + w // 2 - int(54 * s), by + 1), f'{m:.1f} m', font=font(int(26 * s)), fill=col, anchor='mm')

def main():
    src, out, cfg = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3]))
    im = Image.open(src).convert('RGBA'); W, H = im.size; s = cfg.get('scale', 1.0) * H / 1080; tint = cfg.get('tint', '#bfe8ff')
    if 'ring' in cfg: ring(im, cfg.get('ring_pos', [W - 120 * s, 120 * s]), s, cfg['ring'], tint)
    if 'switch' in cfg: switch(im, cfg.get('switch_pos', [W - 330 * s, 120 * s]), s, cfg['switch'], tint)
    if 'dist_m' in cfg: dist(im, cfg.get('dist_pos', [230 * s, H - 80 * s]), s, cfg['dist_m'], cfg.get('dist_max', cfg['dist_m']), cfg.get('dist_warn', False), tint)
    im.convert('RGB').save(out)

if __name__ == '__main__':
    main()
