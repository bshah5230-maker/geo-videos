// Auto-framing for generic puzzle sims: fit each shot so the ACTION (every moving object over the
// whole sim) fills the frame, keeping the hand-picked viewing angle. The grid wall is background,
// never the thing we frame. Also measures how big each object looks on screen, so the rules gate
// can fail a build where objects would be too small on a phone.
//
//   autoFrame(sim, {fill, outroFill, t0, t1})  -> rewrites sim.cams.{wide,push,reveal,outro}
//   objectSizes(sim, cam, t0, t1)              -> {min, median} object diameter / frame height
let ASPECT = 16 / 9; // set per call: 16/9 long-form, 9/16 Shorts
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const basis = (cam) => {
  const f = norm(sub(cam.target, cam.pos));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  return {f, r, u, tan: Math.tan(((cam.fov ?? 42) / 2) * (Math.PI / 180))};
};
// screen coords in [-1,1] (x across, y up) and depth
export const project = (cam, p) => {
  const {f, r, u, tan} = basis(cam);
  const v = sub(p, cam.pos);
  const z = dot(v, f);
  return {x: dot(v, r) / (z * tan * ASPECT), y: dot(v, u) / (z * tan), z};
};

// "diameter" of an object for size checks: sphere 2r; box = geometric mean of its two biggest sides
const objSize = (o) => {
  if (o.shape === 'sphere') return 2 * o.size[0];
  if (o.shape === 'box') {
    const s = [...o.size].sort((a, b) => b - a);
    return Math.sqrt(s[0] * s[1]);
  }
  return o.frameSize ?? 0.1;
};

const posAt = (sim, i, k) => {
  const a = sim.bodies[i];
  const n = a.length / 7;
  const j = Math.max(0, Math.min(n - 1, k)) * 7;
  return [a[j], a[j + 1], a[j + 2]];
};
const quatAt = (sim, i, k) => {
  const a = sim.bodies[i];
  const j = Math.max(0, Math.min(a.length / 7 - 1, k)) * 7;
  return [a[j + 3], a[j + 4], a[j + 5], a[j + 6]];
};
const rot = ([x, y, z, w], v) => {
  // v' = v + 2w(q×v) + 2q×(q×v)
  const q = [x, y, z];
  const t = cross(q, v).map((c) => 2 * c);
  const u = cross(q, t);
  return [v[0] + w * t[0] + u[0], v[1] + w * t[1] + u[1], v[2] + w * t[2] + u[2]];
};
// world-space corners of an object at frame k (boxes and compound parts rotate with the body)
const cornersAt = (sim, i, k) => {
  const o = sim.objects[i];
  const p = posAt(sim, i, k);
  if (o.shape === 'sphere') {
    const r = o.size[0];
    return [[p[0] - r, p[1] - r, p[2]], [p[0] + r, p[1] + r, p[2]], [p[0] - r, p[1] + r, p[2]], [p[0] + r, p[1] - r, p[2]]];
  }
  const q = quatAt(sim, i, k);
  const boxes = o.shape === 'box' ? [{size: o.size, pos: [0, 0, 0]}] : o.parts ?? [];
  const out = [];
  for (const b of boxes) {
    const h = b.size.map((v) => v / 2);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      const c = rot(q, [b.pos[0] + sx * h[0], b.pos[1] + sy * h[1], b.pos[2]]);
      out.push([p[0] + c[0], p[1] + c[1], p[2] + c[2]]);
    }
  }
  return out;
};

// every corner the action reaches between t0 and t1 (sim seconds)
const actionPoints = (sim, t0 = 0, t1 = Infinity, floor = false) => {
  const pts = [];
  const k0 = Math.floor(t0 * sim.hz);
  const k1 = Math.min(sim.frames - 1, Math.ceil(Math.min(t1, 1e6) * sim.hz));
  const step = Math.max(1, Math.floor((k1 - k0) / 240));
  sim.objects.forEach((o, i) => {
    if (o.noFrame) return;
    // the floating letter / tag badge above a ball must stay in shot too (same sizes as GenericScene)
    const r0 = o.size?.[0] ?? 0.1;
    const badge = o.shape === 'compound' || o.key === 'BOARD' || (!o.tag && o.key.length !== 1) ? 0 : o.tag ? Math.max(0.12, Math.min(0.2, r0 * 1.1)) : Math.max(0.08, Math.min(0.26, r0 * 1.6));
    const top = o.shape === 'sphere' ? r0 : (o.size?.[1] ?? 0.1) / 2;
    for (let k = k0; k <= k1; k += step) {
      const cs = cornersAt(sim, i, k);
      pts.push(...cs);
      if (badge) {
        const p = posAt(sim, i, k);
        pts.push([p[0], p[1] + top + badge * 1.05, p[2]]);
      }
      if (floor) for (const c of cs) pts.push([c[0], 0, c[2]]);
    }
  });
  for (const s of sim.statics ?? []) {
    if (!s.frame) continue; // only set pieces that are part of the puzzle (cup, table edge, ...)
    const h = s.shape === 'box' ? s.size.map((v) => v / 2) : [s.size[0], s.size[1] ?? s.size[0], s.size[0]];
    for (const dx of [-h[0], h[0]]) for (const dy of [-h[1], h[1]]) pts.push([s.pos[0] + dx, s.pos[1] + dy, s.pos[2]]);
  }
  return pts;
};

// place the camera along `dir` (unit, target -> camera) at the distance where pts fill the frame.
// band = [low, high] screen-y range the action may use (keeps clear of the question box at the
// top and the answer chips at the bottom); fillX = half-width the action may use.
const fit = (pts, dir, fov, fillX, band = [-0.86, 0.86]) => {
  const lo = pts.reduce((m, p) => [Math.min(m[0], p[0]), Math.min(m[1], p[1]), Math.min(m[2], p[2])], [1e9, 1e9, 1e9]);
  const hi = pts.reduce((m, p) => [Math.max(m[0], p[0]), Math.max(m[1], p[1]), Math.max(m[2], p[2])], [-1e9, -1e9, -1e9]);
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const yc = (band[0] + band[1]) / 2;
  const fillY = (band[1] - band[0]) / 2;
  const {u} = basis({pos: [c[0] + dir[0], c[1] + dir[1], c[2] + dir[2]], target: c, fov});
  const tan = Math.tan(((fov / 2) * Math.PI) / 180);
  const camAt = (d) => {
    const k = -yc * d * tan; // slide the camera so the action sits at screen height yc
    const t = [c[0] + u[0] * k, c[1] + u[1] * k, c[2] + u[2] * k];
    return {pos: [t[0] + dir[0] * d, t[1] + dir[1] * d, t[2] + dir[2] * d], target: t, fov};
  };
  const ok = (d) => {
    const cam = camAt(d);
    return pts.every((p) => {
      const s = project(cam, p);
      return s.z > 0.05 && Math.abs(s.x) <= fillX && Math.abs(s.y - yc) <= fillY;
    });
  };
  let a = 0.05;
  let b = 200;
  for (let it = 0; it < 60; it++) {
    const m = (a + b) / 2;
    if (ok(m)) b = m;
    else a = m;
  }
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const cam = camAt(b);
  return {pos: cam.pos.map(r3), target: cam.target.map(r3), fov};
};

const dirOf = (cam) => norm(sub(cam.pos, cam.target));
let forced = null; // episode may set one viewing direction for all fitted shots (frame.dir)
const dirOfF = (cam) => forced ?? dirOf(cam);

// screen bands: question shots keep clear of the 1–2 line question box and the answer chips
// landscape (16:9) and portrait (9:16 Shorts) layouts: where text and cards sit on screen
const LAYOUT = {
  land: {q: [-0.8, 0.42], r: [-0.8, 0.8], outro: [-0.75, 0.75], outroX: 0.46, hook: [-0.85, 0.45]},
  // Shorts: question at the top, stacked answer pills above YouTube's caption area, WHY card in
  // the lower half (the scene sits in the upper half while it shows)
  port: {q: [-0.22, 0.42], r: [-0.5, 0.66], outro: [0.24, 0.76], outroX: 0.9, hook: [-0.4, 0.5]},
};

export const autoFrame = (sim, opt = {}) => {
  if (!sim.generic || !sim.cams) return sim;
  ASPECT = opt.portrait ? 9 / 16 : 16 / 9;
  const Lb = opt.portrait ? LAYOUT.port : LAYOUT.land;
  const Q_BAND = Lb.q;
  const R_BAND = Lb.r;
  forced = opt.dir ? norm(opt.dir) : null;
  const c = sim.cams;
  const extra = (opt.include ?? []).map((q) => [q[0], q[1], q[2] ?? 0]);
  if (opt.hookT) {
    // the hook only shows the set-up starting to move: frame exactly that
    const hp = [...actionPoints(sim, opt.hookT[0], opt.hookT[1]), ...extra];
    c.hook = fit(hp, dirOfF(c.hook ?? c.reveal ?? c.wide), c.hook?.fov ?? 44, 0.8, Lb.hook);
  }
  if (opt.off) return sim;
  const pts = [...actionPoints(sim, opt.t0 ?? 0, opt.t1 ?? Infinity), ...extra];
  if (!pts.length) return sim;
  // the question shots can frame just the set-up (+ the floor below it) when the action itself
  // flies far out of it (stacked bounce): the reveal then follows the object instead
  const setPts = opt.wideT ? [...actionPoints(sim, opt.wideT[0], opt.wideT[1], true), ...extra] : pts;
  const fill = opt.fill ?? 0.86; // half-width the action may use
  const wideDir = dirOfF(c.wide);
  c.wide = fit(setPts, wideDir, c.wide.fov ?? 40, fill, Q_BAND);
  // push-in: same angle, a little closer (still clear of the question box)
  const push = fit(setPts, wideDir, c.wide.fov, Math.min(0.97, fill + 0.08), [Q_BAND[0] - 0.08, Q_BAND[1] + 0.06]);
  c.push = {pos: push.pos};
  const revDir = dirOfF(c.reveal ?? c.wide);
  let revPts = opt.revealT ? [...actionPoints(sim, opt.revealT[0], opt.revealT[1]), ...extra] : pts;
  // reveal can frame only the decisive region (e.g. the loops), objects roll into shot
  if (opt.revealX) revPts = revPts.filter((p) => p[0] >= opt.revealX[0] && p[0] <= opt.revealX[1]);
  c.reveal = fit(opt.follow ? setPts : revPts, revDir, c.reveal?.fov ?? c.wide.fov, fill + 0.04, R_BAND);
  if (opt.follow) {
    // tracking reveal: keep the set-up framing size, slide up/down with the followed object
    const i = sim.objects.findIndex((o) => o.key === opt.follow);
    const d = Math.hypot(...sub(c.reveal.pos, c.reveal.target));
    c.reveal.follow = {body: i, d: Math.round(d * 1000) / 1000, dir: revDir.map((v) => Math.round(v * 1e4) / 1e4), minY: c.reveal.target[1]};
  }
  if (opt.replayT) {
    // Shorts: fit the replay close-up to what happens in the replay window (narrow frame)
    const rp = [...actionPoints(sim, opt.replayT[0], opt.replayT[1]), ...extra];
    c.replay = fit(rp, dirOfF(c.replay ?? c.reveal), c.replay?.fov ?? 46, 0.9, R_BAND);
  }
  // WHY: the diagram card covers the right ~half; the camera later slides by 0.24 of the frame
  // width (camera.ts), so fit the action into the left half of the frame
  c.outro = fit(opt.follow ? setPts : pts, dirOfF(c.outro ?? c.wide), c.outro?.fov ?? c.wide.fov, Lb.outroX, Lb.outro);
  return sim;
};

// on-screen size of each object: diameter as a fraction of frame height, over sim time [t0,t1]
export const objectSizes = (sim, cam, t0 = 0, t1 = Infinity, keys = null) => {
  const {tan} = basis(cam);
  if (cam.follow) {
    return sim.objects.filter((o) => !o.noSize && (!keys || keys.includes(o.key))).map((o) => ({key: o.key, frac: objSize(o) / (2 * cam.follow.d * tan)}));
  }
  const k0 = Math.floor(t0 * sim.hz);
  const k1 = Math.min(sim.frames - 1, Math.ceil(Math.min(t1, 1e6) * sim.hz));
  const out = [];
  sim.objects.forEach((o, i) => {
    if (keys && !keys.includes(o.key)) return;
    if (o.noSize) return;
    const D = objSize(o);
    let mn = Infinity;
    for (let k = k0; k <= k1; k += Math.max(1, Math.floor((k1 - k0) / 120))) {
      const s = project(cam, posAt(sim, i, k));
      if (s.z <= 0) continue;
      mn = Math.min(mn, D / (2 * s.z * tan));
    }
    out.push({key: o.key, frac: mn});
  });
  return out;
};

// ───────────────────────── Shorts: 9:16 tracking camera ─────────────────────────
// Not a shrunk 16:9 shot: the camera follows the puzzle's objects and is as close as it can be
// while (1) the MAIN object is ~22% of the screen height and (2) every FOCUS object stays inside
// the middle band (question box above, answer pills below). Pre-computed per sim time so the
// rules gate can measure exactly what the viewer sees.
const PORT_BAND = [-0.4, 0.48]; // screen-y band for the action (Shorts)
const PORT_TARGET = 0.22; // main object height / screen height we aim for

// focus keys: "A" = object A, "BOARD#1" = part 1 of a compound object
const focusPoints = (sim, keys, k, extra = []) => {
  const pts = [...extra];
  for (const key of keys) {
    const [name, part] = key.split('#');
    const i = sim.objects.findIndex((o) => o.key === name);
    if (i < 0) throw new Error(`focus: no object ${name}`);
    const cs = cornersAt(sim, i, k);
    pts.push(...(part === undefined ? cs : cs.slice(Number(part) * 4, Number(part) * 4 + 4)));
  }
  return pts;
};

const smooth = (arr, half, fn = 'avg') =>
  arr.map((_, i) => {
    const w = arr.slice(Math.max(0, i - half), Math.min(arr.length, i + half + 1));
    return fn === 'max' ? Math.max(...w) : w.reduce((a, b) => a + b, 0) / w.length;
  });

export const trackPortrait = (sim, opt = {}) => {
  const keys = opt.focus ?? sim.objects.filter((o) => !o.noSize).map((o) => o.key);
  const mainKey = opt.main ?? keys[0].split('#')[0];
  const main = sim.objects.find((o) => o.key === mainKey);
  const D = objSize(main);
  const fov = opt.fov ?? 34; // a little narrower: less near/far size distortion this close
  const tan = Math.tan(((fov / 2) * Math.PI) / 180);
  const dir = norm(opt.dir ?? [0.15, 0.25, 1]);
  const {r, u} = basis({pos: dir, target: [0, 0, 0], fov});
  const f = dir.map((v) => -v);
  const band = opt.band ?? PORT_BAND;
  const yc = (band[0] + band[1]) / 2;
  const half = (band[1] - band[0]) / 2;
  const target = opt.target ?? PORT_TARGET;
  const aspect = 9 / 16;
  const extra = (opt.include ?? []).map((q) => [q[0], q[1], q[2] ?? 0]);
  const hz = 30;
  const dur = (sim.frames - 1) / sim.hz;
  const n = Math.floor(dur * hz) + 1;
  const C = [];
  const HV = [];
  for (let j = 0; j < n; j++) {
    // until: this track is only used up to that sim time (question/opening), so later spread is ignored
    const k = opt.static !== undefined ? Math.round(opt.static * sim.hz) : Math.round(Math.min(j / hz, opt.until ?? Infinity) * sim.hz);
    // focusAfter {t, focus}: change what the camera keeps in frame at sim time t (eased by the smoothing)
    const fk = opt.focusAfter && k / sim.hz >= opt.focusAfter.t ? opt.focusAfter.focus : keys;
    const pts = focusPoints(sim, fk, Math.min(sim.frames - 1, k), extra);
    const pr = pts.map((p) => [dot(p, r), dot(p, u), dot(p, f)]);
    const lo = [0, 1, 2].map((a) => Math.min(...pr.map((q) => q[a])));
    const hi = [0, 1, 2].map((a) => Math.max(...pr.map((q) => q[a])));
    C.push([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]);
    HV.push(Math.max(D / target, (hi[1] - lo[1]) / (half * 0.92), (hi[0] - lo[0]) / (aspect * 0.9)));
  }
  // no zoom jitter: widen early (moving max), then ease (moving average); centre eased too
  const sw = opt.smooth ?? 9; // smoothing half-window in 1/30 s samples (smaller = follows sooner)
  const hv = smooth(smooth(HV, sw, 'max'), sw);
  const cs = [0, 1, 2].map((a) => smooth(C.map((c) => c[a]), Math.max(2, Math.round(sw * 0.67))));
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const pts = hv.map((H, j) => {
    const cr = cs[0][j];
    const cu = cs[1][j] - yc * H / 2; // slide so the action sits in the band
    const cf = cs[2][j];
    const t = [0, 1, 2].map((a) => cr * r[a] + cu * u[a] + cf * f[a]);
    const d = H / (2 * tan);
    return [...[0, 1, 2].map((a) => r3(t[a] + dir[a] * d)), ...t.map(r3)];
  });
  return {hz, fov, pts, hv: hv.map(r3), D: r3(D), main: mainKey};
};

// main object size (fraction of screen height) over sim window [t0, t1] of a track
export const trackSize = (tr, t0 = 0, t1 = Infinity) => {
  const j0 = Math.max(0, Math.floor(t0 * tr.hz));
  const j1 = Math.min(tr.hv.length - 1, Math.ceil(Math.min(t1, 1e6) * tr.hz));
  let m = Infinity;
  for (let j = j0; j <= j1; j++) m = Math.min(m, tr.D / tr.hv[j]);
  return m;
};
