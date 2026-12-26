// Cartoon face drawn on a visor (engine part, no character design here): big eyes with pupils, lids, brows,
// a mouth with many shapes, and small extras (sweat, blush, marks). Every expression is a set of numbers, so two
// expressions blend smoothly; discrete shapes (mouth type, eye type) cross-fade.
export type MouthShape = 'smile' | 'grin' | 'o' | 'smirk' | 'wobble' | 'teeth' | 'pout' | 'flat';
export type EyeShape = 'round' | 'happy' | 'spiral' | 'squeeze';
export type FaceParams = {
  eye: EyeShape;
  open: number; // eye height scale (1 = normal, 1.3 = wide)
  pupil: number; // pupil radius scale (0.5 = tiny/shocked)
  lidL: number; // upper lid cover 0..1 (left eye on screen = character's right)
  lidR: number;
  lidTilt: number; // + = lids slope down toward the nose (determined)
  browY: number; // brow height offset (px, + = higher)
  browL: number; // brow inner angle (deg, + = inner end down / angry, - = worried)
  browR: number;
  browRaise: [number, number]; // extra lift per brow (px) for a single raised brow
  mouth: MouthShape;
  mw: number; // mouth width scale
  mcurve: number; // smile (+) / frown (-) for line mouths
  mopen: number; // jaw open 0..1 (o / grin)
  mx: number; // mouth x offset (px)
  sweat: number; // 0..3 drops
  blush: number; // 0..1
  mark: '' | '!' | '?' | 'sparkle' | 'stars';
};

export const FACE0: FaceParams = {eye: 'round', open: 1, pupil: 1, lidL: 0, lidR: 0, lidTilt: 0, browY: 0, browL: 0, browR: 0, browRaise: [0, 0], mouth: 'smile', mw: 1, mcurve: 0.3, mopen: 0, mx: 0, sweat: 0, blush: 0, mark: ''};

// expression presets (situational names); anything not given uses FACE0
export const EXPRESSIONS: Record<string, Partial<FaceParams>> = {
  neutral: {mcurve: 0.15},
  happy: {eye: 'happy', mouth: 'smile', mcurve: 0.8, browY: 8},
  curious: {open: 1.05, browRaise: [0, 26], browL: 4, browR: -10, mouth: 'o', mopen: 0.25, mw: 0.5, mx: 18},
  confident: {lidL: 0.28, lidR: 0.28, browL: 6, browR: 6, browY: -4, mouth: 'smirk', mcurve: 0.7, mw: 1.05},
  nervous: {open: 0.85, pupil: 0.75, browL: -16, browR: -16, browY: 10, mouth: 'wobble', mw: 0.9, mcurve: -0.1, sweat: 2},
  determined: {lidL: 0.35, lidR: 0.35, lidTilt: 14, browL: 20, browR: 20, browY: -12, mouth: 'teeth', mw: 1.0, mopen: 0.35},
  excited: {open: 1.25, pupil: 1.1, browY: 20, browL: -4, browR: -4, mouth: 'grin', mopen: 0.85, mw: 1.25, mcurve: 1, mark: 'sparkle'},
  amazed: {open: 1.35, pupil: 0.9, browY: 30, browL: -8, browR: -8, mouth: 'o', mopen: 1, mw: 0.9},
  shocked: {open: 1.4, pupil: 0.45, browY: 36, browL: -12, browR: -12, mouth: 'o', mopen: 0.55, mw: 0.6, mark: '!'},
  triumphant: {eye: 'happy', browY: 18, mouth: 'grin', mopen: 0.9, mw: 1.3, mcurve: 1, mark: 'stars'},
  embarrassed: {open: 0.9, lidL: 0.25, lidR: 0.25, browL: -14, browR: -14, browY: 6, mouth: 'wobble', mcurve: 0.35, mw: 0.85, mx: 14, blush: 1, sweat: 1},
  smug: {lidL: 0.48, lidR: 0.12, browRaise: [0, 22], browL: 10, browR: -4, mouth: 'smirk', mcurve: 0.9, mw: 1.1, mx: 12},
  worried: {open: 1.1, pupil: 0.8, browL: -22, browR: -22, browY: 14, mouth: 'pout', mcurve: -0.8, mw: 0.75, sweat: 1},
  dizzy: {eye: 'spiral', browL: -6, browR: 8, mouth: 'wobble', mw: 1.1, mcurve: 0, mopen: 0.1},
  delighted: {open: 1.12, pupil: 1.05, browY: 16, browL: -4, browR: -4, mouth: 'grin', mopen: 0.7, mw: 1.15, mcurve: 1},
  suspense: {open: 1.28, pupil: 0.85, browY: 20, browL: -6, browR: -6, mouth: 'flat', mw: 0.5, mcurve: -0.05},
  think: {lidL: 0.2, lidR: 0.2, browRaise: [24, 0], mouth: 'flat', mw: 0.7, mx: -14},
  // film expressions: no marks or drops, the eyes, brows and mouth carry it
  panic: {open: 1.45, pupil: 0.42, browY: 14, browL: -20, browR: -20, mouth: 'o', mopen: 0.8, mw: 0.7},
  scream: {open: 1.5, pupil: 0.38, browY: 26, browL: -28, browR: -28, mouth: 'o', mopen: 1.25, mw: 1.15},   // terror: mouth wide open
  scared: {open: 1.25, pupil: 0.6, browY: 22, browL: -24, browR: -24, mouth: 'wobble', mw: 0.8, mcurve: -0.6},
  scaredSad: {open: 1.18, pupil: 0.62, browY: 18, browL: -28, browR: -28, mouth: 'pout', mw: 0.65, mcurve: -1},
  // effort: brows pushed up and together, eyes narrowed, teeth gritted (not angry)
  // eyes squeezed shut with effort (> <), teeth gritted
  effort: {eye: 'squeeze', browY: 10, browL: -12, browR: -12, mouth: 'teeth', mw: 1.05, mcurve: -0.2, mopen: 0.45},
  // focused, set on a goal (not angry): level brows, steady eyes, a firm small mouth
  focus: {open: 1.0, pupil: 0.95, lidL: 0.12, lidR: 0.12, browY: 2, browL: 3, browR: 3, mcurve: 0.05, mw: 0.7},
  relief: {open: 0.75, lidL: 0.3, lidR: 0.3, browY: 10, browL: -10, browR: -10, mouth: 'smile', mcurve: 0.55, mw: 0.85},
  calm: {open: 0.85, lidL: 0.22, lidR: 0.22, browY: 4, browL: -3, browR: -3, mcurve: 0.25, mw: 0.7},
  strain: {open: 0.92, pupil: 0.85, lidL: 0.28, lidR: 0.28, browY: 8, browL: -16, browR: -16, mouth: 'teeth', mw: 0.95, mcurve: -0.15, mopen: 0.35},
  sad: {open: 1.0, pupil: 0.9, lidL: 0.22, lidR: 0.22, browY: 12, browL: -26, browR: -26, mouth: 'pout', mw: 0.7, mcurve: -0.9},
};

export const faceOf = (name: string): FaceParams => ({...FACE0, ...(EXPRESSIONS[name] ?? EXPRESSIONS.neutral)});

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const mixFace = (a: FaceParams, b: FaceParams, u: number): FaceParams => ({
  ...(u < 0.5 ? a : b),
  open: lerp(a.open, b.open, u),
  pupil: lerp(a.pupil, b.pupil, u),
  lidL: lerp(a.lidL, b.lidL, u),
  lidR: lerp(a.lidR, b.lidR, u),
  lidTilt: lerp(a.lidTilt, b.lidTilt, u),
  browY: lerp(a.browY, b.browY, u),
  browL: lerp(a.browL, b.browL, u),
  browR: lerp(a.browR, b.browR, u),
  browRaise: [lerp(a.browRaise[0], b.browRaise[0], u), lerp(a.browRaise[1], b.browRaise[1], u)],
  mw: lerp(a.mw, b.mw, u),
  mcurve: lerp(a.mcurve, b.mcurve, u),
  mopen: lerp(a.mopen, b.mopen, u),
  mx: lerp(a.mx, b.mx, u),
  sweat: lerp(a.sweat, b.sweat, u),
  blush: lerp(a.blush, b.blush, u),
});

// canvas layout (1024 x 640): the visible visor face area is the centre; eyes at y ~280, mouth at y ~470
export const FACE_W = 1024;
export const FACE_H = 640;

export const drawFace = (g: CanvasRenderingContext2D, f: FaceParams, opt: {ink: string; bg: string; look?: [number, number]; blink?: number; alpha?: number; t?: number}) => {
  const {ink} = opt;
  const [lx, ly] = opt.look ?? [0, 0];
  const blink = Math.max(0, Math.min(1, opt.blink ?? 0));
  g.save();
  g.globalAlpha = opt.alpha ?? 1;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.shadowColor = ink;
  g.shadowBlur = 26;
  const EY = 270;
  const EX = [360, 664];
  const rx = 86;
  const ry = 108 * f.open * (1 - 0.92 * blink);
  // ---- eyes
  EX.forEach((x, i) => {
    const lid = i === 0 ? f.lidL : f.lidR;
    if (f.eye === 'happy' || blink > 0.85) {
      g.strokeStyle = ink;
      g.lineWidth = 28;
      g.beginPath();
      if (f.eye === 'happy') g.arc(x, EY + 30, 60, 1.12 * Math.PI, 1.88 * Math.PI);
      else {
        g.moveTo(x - 60, EY + 10);
        g.quadraticCurveTo(x, EY + 26, x + 60, EY + 10);
      }
      g.stroke();
      return;
    }
    if (f.eye === 'squeeze') {   // > <: shut tight
      g.strokeStyle = ink; g.lineWidth = 24; g.lineCap = 'round'; g.lineJoin = 'round';
      const d = i === 0 ? 1 : -1;
      g.beginPath(); g.moveTo(x - 52 * d, EY - 34); g.lineTo(x + 40 * d, EY); g.lineTo(x - 52 * d, EY + 34); g.stroke();
      return;
    }
    if (f.eye === 'spiral') {
      // two big clear spirals: wide spacing, a dark gap between the turns so they never melt into a blob
      const rot = (opt.t ?? 0) * 2.2 * (i ? -1 : 1);
      g.lineCap = 'round';
      g.strokeStyle = ink;
      g.lineWidth = 13;
      g.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.08) {
        const r = 8 + a * 5.8;
        const px = x + Math.cos(a + rot) * r;
        const py = EY + Math.sin(a + rot) * r * 0.95;
        if (a === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.stroke();
      return;
    }
    // white of the eye
    g.fillStyle = ink;
    g.beginPath();
    g.ellipse(x, EY, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
    // pupil (looks toward the target)
    g.shadowBlur = 0;
    g.fillStyle = opt.bg;
    const pr = 40 * f.pupil;
    const px = x + lx * 1.6;
    const py = EY + ly * 1.4 + 6;
    g.beginPath();
    g.arc(px, py, pr, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = ink;
    g.beginPath();
    g.arc(px + pr * 0.35, py - pr * 0.4, Math.max(4, pr * 0.28), 0, Math.PI * 2);
    g.fill();
    // upper lid (visor colour), sloping with lidTilt (toward the nose)
    if (lid > 0.01) {
      const top = EY - ry - 4;
      const cut = top + (2 * ry + 8) * lid;
      const s = (i === 0 ? 1 : -1) * f.lidTilt;
      g.fillStyle = opt.bg;
      g.beginPath();
      g.moveTo(x - rx - 10, top - 10);
      g.lineTo(x + rx + 10, top - 10);
      g.lineTo(x + rx + 10, cut + s);
      g.lineTo(x - rx - 10, cut - s);
      g.closePath();
      g.fill();
    }
    g.shadowBlur = 18;
  });
  // ---- brows
  g.strokeStyle = ink;
  g.lineWidth = 26;
  EX.forEach((x, i) => {
    const s = i === 0 ? 1 : -1; // inner end is toward the centre
    const ang = ((i === 0 ? f.browL : f.browR) * Math.PI) / 180;
    const by = EY - 108 * Math.max(0.85, f.open) - 44 - f.browY - f.browRaise[i];
    const half = 70;
    const ix = x + s * half;
    const ox = x - s * half;
    g.beginPath();
    g.moveTo(ox, by - Math.sin(ang) * half * 0.6);
    g.quadraticCurveTo(x, by - 14 - Math.sin(ang) * 4, ix, by + Math.sin(ang) * half * 0.9);
    g.stroke();
  });
  // ---- mouth
  const MX = 512 + f.mx;
  const MY = 492;
  const w = 140 * f.mw;
  g.lineWidth = 24;
  g.fillStyle = opt.bg;
  switch (f.mouth) {
    case 'o': {
      g.beginPath();
      g.ellipse(MX, MY + 10, 34 + 30 * f.mw, 26 + 70 * f.mopen, 0, 0, Math.PI * 2);
      g.fillStyle = ink;
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = opt.bg;
      g.beginPath();
      g.ellipse(MX, MY + 10, 20 + 28 * f.mw, 14 + 62 * f.mopen, 0, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case 'grin': {
      // open smile: a D shape, with a tongue hint
      const h = 40 + 70 * f.mopen;
      g.fillStyle = ink;
      g.beginPath();
      g.moveTo(MX - w, MY - 10);
      g.quadraticCurveTo(MX, MY + 8, MX + w, MY - 10);
      g.quadraticCurveTo(MX + w * 0.9, MY + h * 1.25, MX, MY + h * 1.2);
      g.quadraticCurveTo(MX - w * 0.9, MY + h * 1.25, MX - w, MY - 10);
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = opt.bg;
      g.beginPath();
      g.moveTo(MX - w * 0.8, MY + 4);
      g.quadraticCurveTo(MX, MY + 18, MX + w * 0.8, MY + 4);
      g.quadraticCurveTo(MX + w * 0.7, MY + h, MX, MY + h * 1.0);
      g.quadraticCurveTo(MX - w * 0.7, MY + h, MX - w * 0.8, MY + 4);
      g.fill();
      break;
    }
    case 'teeth': {
      const h = 34 + 30 * f.mopen;
      g.strokeStyle = ink;
      g.lineWidth = 14;
      g.beginPath();
      g.roundRect(MX - w * 0.85, MY - h / 2, w * 1.7, h, 16);
      g.stroke();
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(MX - w * 0.85, MY);
      g.lineTo(MX + w * 0.85, MY);
      for (let k = -2; k <= 2; k++) {
        g.moveTo(MX + k * w * 0.32, MY - h / 2);
        g.lineTo(MX + k * w * 0.32, MY + h / 2);
      }
      g.stroke();
      break;
    }
    case 'wobble': {
      g.strokeStyle = ink;
      g.beginPath();
      for (let k = 0; k <= 24; k++) {
        const u = k / 24;
        const x = MX - w + 2 * w * u;
        const y = MY + Math.sin(u * Math.PI * 4 + (opt.t ?? 0) * 10) * 9 - f.mcurve * 40 * Math.sin(u * Math.PI);
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      break;
    }
    case 'smirk': {
      g.strokeStyle = ink;
      g.beginPath();
      g.moveTo(MX - w * 0.8, MY + 6);
      g.quadraticCurveTo(MX + w * 0.1, MY + 16, MX + w * 0.9, MY - 40 * f.mcurve);
      g.stroke();
      break;
    }
    case 'pout': {
      g.strokeStyle = ink;
      g.beginPath();
      g.moveTo(MX - w * 0.6, MY + 18);
      g.quadraticCurveTo(MX, MY - 34 * Math.abs(f.mcurve), MX + w * 0.6, MY + 18);
      g.stroke();
      break;
    }
    case 'flat': {
      g.strokeStyle = ink;
      g.beginPath();
      g.moveTo(MX - w * 0.7, MY);
      g.lineTo(MX + w * 0.7, MY + 4);
      g.stroke();
      break;
    }
    default: {
      // smile / frown line
      g.strokeStyle = ink;
      g.beginPath();
      g.moveTo(MX - w, MY - 20 * f.mcurve);
      g.quadraticCurveTo(MX, MY + 60 * f.mcurve, MX + w, MY - 20 * f.mcurve);
      g.stroke();
    }
  }
  // ---- extras
  g.shadowBlur = 10;
  if (f.blush > 0.02) {
    g.fillStyle = `rgba(255,120,170,${0.75 * f.blush})`;
    for (const x of [EX[0] - 30, EX[1] + 30]) {
      g.beginPath();
      g.ellipse(x, 410, 56, 22, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const drops = Math.round(f.sweat);
  g.fillStyle = '#9fe0ff';
  for (let k = 0; k < drops; k++) {
    const x = [EX[1] + 140, EX[0] - 140, EX[1] + 120][k];
    const y = [EY - 120, EY - 90, EY + 20][k];
    g.beginPath();
    g.moveTo(x, y - 34);
    g.quadraticCurveTo(x + 24, y + 6, x, y + 18);
    g.quadraticCurveTo(x - 24, y + 6, x, y - 34);
    g.fill();
  }
  if (f.mark) {
    g.fillStyle = f.mark === '!' ? '#ffd84a' : ink;
    if (f.mark === '!') {
      g.beginPath();
      g.roundRect(EX[1] + 120, EY - 190, 30, 90, 14);
      g.fill();
      g.beginPath();
      g.arc(EX[1] + 135, EY - 70, 17, 0, Math.PI * 2);
      g.fill();
    } else if (f.mark === '?') {
      g.font = 'bold 150px sans-serif';
      g.fillText('?', EX[1] + 110, EY - 60);
    } else {
      const star = (x: number, y: number, r: number) => {
        g.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (Math.PI / 5) * k - Math.PI / 2;
          const rr = k % 2 ? r * 0.42 : r;
          g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.closePath();
        g.fill();
      };
      if (f.mark === 'stars') {
        g.fillStyle = '#ffd84a';
        star(EX[0] - 150, EY - 120, 34);
        star(EX[1] + 150, EY - 120, 34);
      } else {
        star(EX[0] - 140, EY - 90, 22);
        star(EX[1] + 140, EY - 100, 26);
        star(EX[1] + 165, EY + 10, 15);
      }
    }
  }
  g.restore();
};
