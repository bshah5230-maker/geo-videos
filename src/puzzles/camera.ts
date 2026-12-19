// Shot camera for puzzle episodes: a preset per (sim, shot), eased with GSAP. Continuous shots
// span QUESTION→CHOICES→PAUSE and WINNER→WHY→SCORE so the camera drifts instead of cutting.
import gsap from 'gsap';
import * as THREE from 'three';
import type {SimData, Timeline} from './types';
import {poseAt} from './data';

type V3 = [number, number, number];
export interface Cam {
  pos: V3;
  target: V3;
  fov: number;
  up?: V3; // optional camera roll (face close-ups ride with the rider)
}
const ease = gsap.parseEase('power2.inOut');
const easeOut = gsap.parseEase('power3.out');
const L = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();

const spanOf = (tl: Timeline, vt: number) => {
  const s = tl.segments.find((x) => vt >= x.from && vt < x.to) ?? tl.segments[tl.segments.length - 1];
  const group = (kinds: string[]) => {
    const segs = tl.segments.filter((x) => x.puzzle === s.puzzle && x.index === s.index && kinds.includes(x.kind));
    return {from: segs[0].from, to: segs[segs.length - 1].to};
  };
  if (['question', 'choices', 'pause'].includes(s.kind)) return {shot: 'intro', ...group(['question', 'choices', 'pause']), seg: s};
  if (['winner', 'why', 'score'].includes(s.kind)) return {shot: 'outro', ...group(['winner', 'why', 'score']), seg: s};
  return {shot: s.kind, from: s.from, to: s.to, seg: s};
};

const leadZ = (sim: SimData, st: number) => {
  let z = -1e9;
  for (let i = 0; i < sim.bodies.length; i++) {
    poseAt(sim, i, st, P, Q);
    z = Math.max(z, P.z);
  }
  return z;
};

export type Shot = {u: number; pos: V3; target: V3; fov: number; cut?: boolean};
export type Shots = Record<string, Shot[]>;
// explicit shots: keys at segment fraction u; a key with cut: true starts a new shot (hard cut), otherwise the camera
// eases from the previous key. Returns null when the current segment has no shots.
export const shotAt = (shots: Shots | undefined, segs: {kind: string; from: number; to: number}[], vt: number): Cam | null => {
  if (!shots) return null;
  const cur = segs.find((x) => vt >= x.from && vt < x.to) ?? segs[segs.length - 1];
  const sk = shots[cur.kind];
  if (!sk || !sk.length) return null;
  const ez = (x: number) => x * x * (3 - 2 * x);
  const Lp = (a: V3, b: V3, w: number): V3 => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
  const u = Math.max(0, Math.min(1, (vt - cur.from) / Math.max(1e-6, cur.to - cur.from)));
  let j = 0;
  while (j < sk.length - 1 && sk[j + 1].u <= u) j++;
  const a = sk[j];
  const b = sk[j + 1];
  if (!b || b.cut) return {pos: a.pos, target: a.target, fov: a.fov};
  const w = ez((u - a.u) / Math.max(1e-6, b.u - a.u));
  return {pos: Lp(a.pos, b.pos, w), target: Lp(a.target, b.target, w), fov: a.fov + (b.fov - a.fov) * w};
};

export const cameraAt = (tl: Timeline, sims: Record<string, SimData>, vt: number, puzzle: string, st: number, portrait = false): Cam => {
  const sp = spanOf(tl, vt);
  const u = Math.max(0, Math.min(1, (vt - sp.from) / Math.max(1e-6, sp.to - sp.from)));
  const e = ease(u);
  const sim = sims[puzzle];
  // diagram panel sits on the right during WHY: ease the framing so the scene moves left
  const whySeg = tl.segments.find((x) => x.kind === 'why' && x.puzzle === sp.seg.puzzle && x.index === sp.seg.index);
  const why = whySeg ? ease(Math.max(0, Math.min(1, (vt - whySeg.from) / 0.9))) : 0;

  const gen = sim as unknown as {generic?: boolean; cams?: Record<string, Cam & {pos: V3}>; camsP?: Record<string, Cam & {pos: V3}>; grid?: {w: number}};
  if (gen.generic && gen.cams) {
    // Shorts use shots framed for 9:16 (the WHY card sits below the scene, so no sideways slide)
    const c = portrait && gen.camsP ? gen.camsP : gen.cams;
    const wide = c.wide;
    const push = {pos: (c.push?.pos ?? wide.pos) as V3, target: wide.target, fov: wide.fov};
    const drift = (a: Cam, k: number): Cam => ({pos: [a.pos[0] + 0.04 * k, a.pos[1] + 0.02 * k, a.pos[2] - 0.06 * k], target: a.target, fov: a.fov});
    // during WHY the diagram panel covers the right of the frame: slide the view so the scene sits left
    const shifted = (a: Cam): Cam => {
      const d = Math.hypot(a.pos[0] - a.target[0], a.pos[1] - a.target[1], a.pos[2] - a.target[2]);
      const visW = 2 * d * Math.tan(((a.fov / 2) * Math.PI) / 180) * (16 / 9);
      const dx = portrait ? 0 : 0.24 * visW * why;
      return {pos: [a.pos[0] + dx, a.pos[1], a.pos[2]], target: [a.target[0] + dx, a.target[1], a.target[2]], fov: a.fov};
    };
    // Shorts: the 9:16 tracking camera (pre-computed per sim time), WHY card time eases to the outro
    type Track = {hz: number; fov: number; pts: number[][]};
    const tr = (c as unknown as {track?: Track; trackReveal?: Track; trackReplay?: Track});
    if (portrait && tr.track) {
      const at = (k: Track, t: number): Cam => {
        const x = Math.max(0, Math.min(k.pts.length - 1, t * k.hz));
        const j = Math.floor(x);
        const a = k.pts[j];
        const b = k.pts[Math.min(k.pts.length - 1, j + 1)];
        const q = x - j;
        const m = a.map((v, i) => v + (b[i] - v) * q);
        return {pos: [m[0], m[1], m[2]], target: [m[3], m[4], m[5]], fov: k.fov};
      };
      const rev = tr.trackReveal ?? tr.track;
      const k = sp.shot === 'replay' ? tr.trackReplay ?? rev : ['reveal', 'realtime', 'outro'].includes(sp.shot) ? rev : tr.track;
      const lk = (tl as unknown as {look?: {camera?: string}}).look;
      if (lk?.camera === 'cinematic') {
        // never below the floor (keeps the floor and its reflection in shot at the low angles)
        const up = (c: Cam): Cam => ({...c, pos: [c.pos[0], Math.max(c.pos[1], 0.9), c.pos[2]]});
        // cinematic Shorts: slow push-in (low angle comes from the track's direction) until the reveal,
        // a smooth orbit through the slow-mo reveal, a hard cut to a second angle for the replay,
        // then hold the orbit's end for the answer and end card
        const segs = tl.segments;
        const rs = segs.find((x) => x.kind === 'reveal' || x.kind === 'face');
        const cur = segs.find((x) => vt >= x.from && vt < x.to) ?? segs[segs.length - 1];
        const ez = (x: number) => x * x * (3 - 2 * x);
        // explicit shots per segment (host Shorts)
        const shotCam = shotAt((tl as unknown as {look?: {shots?: Shots}}).look?.shots, segs, vt);
        if (shotCam) return shotCam;
        // rider face close-ups: 'face' segments, and the first part of the answer (camera rides with the cart)
        const fs = (tl as unknown as {look?: {faceShot?: {head: V3; cam: V3; fov?: number; winner?: number}}}).look?.faceShot;
        if (fs && (cur.kind === 'face' || (cur.kind === 'winner' && vt < cur.from + (fs.winner ?? 0)))) {
          const objs = (sim as unknown as {objects: {look?: string}[]}).objects;
          const i = objs.findIndex((o) => o.look === 'pilot-cart');
          const P = new THREE.Vector3();
          const Q = new THREE.Quaternion();
          poseAt(sim, i, st, P, Q);
          const w = (v: V3) => new THREE.Vector3(...v).applyQuaternion(Q).add(P);
          const h = w(fs.head);
          const c = w(fs.cam);
          const upv = new THREE.Vector3(0, 1, 0).applyQuaternion(Q);
          return {pos: [c.x, c.y, c.z], target: [h.x, h.y, h.z], fov: fs.fov ?? 32, up: [upv.x, upv.y, upv.z]};
        }
        if (cur.kind === 'replay') return up(at(tr.trackReplay ?? rev, st));
        if (cur.kind === 'loopback') return up(at(tr.track, st)); // same close-up as frame 0 -> seamless loop
        if (cur.kind === 'winner' || cur.kind === 'endcard') return up(at((tr as {trackAnswer?: typeof rev}).trackAnswer ?? rev, st)); // answer + end card: own angle if set, else the reveal angle
        const before = !rs || vt < rs.from;
        const wide = (tl as unknown as {look?: {wide?: {pos: V3; target: V3; fov: number; push?: number}}}).look?.wide;
        if (before && wide) {
          // wide establishing shot, far back and low: slow push-in toward the target until the reveal cuts to close-ups
          const u = ez(Math.min(1, vt / Math.max(0.1, rs ? rs.from : 1)));
          const k2 = 1 - (wide.push ?? 0.1) * u;
          const w2: V3 = [wide.target[0] + (wide.pos[0] - wide.target[0]) * k2, wide.target[1] + (wide.pos[1] - wide.target[1]) * k2, wide.target[2] + (wide.pos[2] - wide.target[2]) * k2];
          const pb = (wide as {pullBack?: [number, number]}).pullBack;
          if (pb && vt < pb[1]) {
            // hook: start on a close-up of the ball (tracked), then pull back fast to reveal the giant dome
            const near = at(tr.track, st);
            const u0 = vt <= pb[0] ? 0 : Math.min(1, (vt - pb[0]) / (pb[1] - pb[0]));
            const q = 1 - (1 - u0) * (1 - u0) * (1 - u0); // ease-out: visibly moving from frame 1
            return up({pos: L(near.pos, w2, q), target: L(near.target, wide.target, q), fov: near.fov + (wide.fov - near.fov) * q});
          }
          return {pos: w2, target: wide.target, fov: wide.fov};
        }
        const base = at(before ? tr.track : rev, st);
        const v = [base.pos[0] - base.target[0], base.pos[1] - base.target[1], base.pos[2] - base.target[2]];
        let scale = 1;
        let ang = 0;
        if (before) scale = 1.1 - 0.16 * ez(Math.min(1, vt / Math.max(0.1, rs ? rs.from : 1)));
        else {
          scale = 0.94;
          ang = 0.5 * ez(cur.kind === 'reveal' ? (vt - cur.from) / (cur.to - cur.from) : 1) + (cur.kind === 'reveal' ? 0 : 0.03 * (vt - rs!.to));
        }
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const w: V3 = [(v[0] * ca + v[2] * sa) * scale, v[1] * scale, (-v[0] * sa + v[2] * ca) * scale];
        return up({pos: [base.target[0] + w[0], base.target[1] + w[1], base.target[2] + w[2]], target: base.target, fov: base.fov});
      }
      const here = at(k, st);
      if (sp.shot !== 'outro') return here;
      const o = c.outro;
      return {pos: L(here.pos, o.pos as V3, why), target: L(here.target, o.target as V3, why), fov: here.fov + (o.fov - here.fov) * why};
    }
    switch (sp.shot) {
      case 'hook':
        return drift(c.hook ?? c.replay, e);
      case 'intro':
      case 'promise':
        return {pos: L(wide.pos, push.pos, e), target: wide.target, fov: wide.fov};
      case 'realtime':
      case 'reveal': {
        const f = (c.reveal as Cam & {follow?: {body: number; d: number; dir: V3; minY: number}}).follow;
        if (!f) return drift(c.reveal, e);
        // tracking reveal: average the object's height over ±0.1 s of sim time (no jitter)
        let y = 0;
        for (let k = -2; k <= 2; k++) {
          poseAt(sim, f.body, Math.max(0, st + k * 0.05), P, Q);
          y += P.y / 5;
        }
        const t: V3 = [c.reveal.target[0], Math.max(f.minY, y), c.reveal.target[2]];
        return {pos: [t[0] + f.dir[0] * f.d, t[1] + f.dir[1] * f.d, t[2] + f.dir[2] * f.d], target: t, fov: c.reveal.fov};
      }
      case 'replay':
        return drift(c.replay, e);
      case 'outro':
        return shifted(drift(c.outro, e * 0.5));
      default:
        return {pos: L(push.pos, wide.pos, e), target: wide.target, fov: wide.fov};
    }
  }
  if (sim.sim === 'roll-race') {
    const g = sim.geometry as {angle: number; top: {y: number}; zBottom: number; wallZ: number};
    const yAt = (z: number) => Math.max(0, g.top.y - z * Math.tan(g.angle));
    switch (sp.shot) {
      case 'intro':
        return {pos: L([2.7, 1.7, -1.7], [1.25, 1.0, -1.05], e), target: L([0, 0.5, 0.7], [0, 0.72, 0.15], e), fov: 42 - 6 * e};
      case 'realtime':
      case 'reveal': {
        const z = Math.min(g.wallZ - 0.6, leadZ(sim, st));
        const y = yAt(z);
        // ahead of the racers, looking back up the ramp: all three lanes side by side
        const zc = Math.min(z + 2.4, g.wallZ - 0.3);
        return {pos: [1.1, yAt(zc) + 1.05, zc], target: [0, y + 0.05, z - 0.45], fov: 42};
      }
      case 'replay':
        return {pos: L([0.75, 0.3, g.zBottom + 1.0], [0.6, 0.26, g.zBottom + 0.85], e), target: [-0.1, 0.22, g.zBottom - 0.7], fov: 40};
      case 'outro':
        return {pos: L([1.6, 0.85, g.wallZ - 2.2], [2.4, 1.25, g.wallZ - 3.0], e), target: L([0, 0.15, g.wallZ - 0.4], [-1.1, 0.2, g.wallZ - 0.7], why), fov: 38};
      default:
        return {pos: L([3.6, 2.3, -1.2], [4.0, 2.6, -1.6], e), target: [0, 0.3, 3], fov: 46};
    }
  }
  if (sim.sim === 'track-race') {
    const g = sim.geometry as {Lz: number; H: number};
    switch (sp.shot) {
      case 'intro':
        return {pos: L([4.4, 2.6, -0.9], [3.3, 2.1, -0.15], e), target: L([0, 0.9, 1.7], [0, 1.15, 1.25], e), fov: 44 - 4 * e};
      case 'realtime':
      case 'reveal': {
        const z = Math.min(g.Lz + 0.6, Math.max(1.4, leadZ(sim, st)));
        return {pos: [3.3, 2.3, -0.9 + 0.25 * z], target: [0, 0.7, 1.3 + 0.35 * z], fov: 44};
      }
      case 'replay':
        return {pos: L([1.5, 0.32, g.Lz + 1.35], [1.25, 0.3, g.Lz + 1.15], e), target: [0, 0.45, g.Lz - 1.1], fov: 42};
      case 'outro':
        return {pos: L([3.4, 1.4, g.Lz + 2.7], [3.9, 1.7, g.Lz + 3.1], e), target: L([0, 0.35, g.Lz + 0.8], [-1.2, 0.45, g.Lz + 0.7], why), fov: 42};
      default:
        return {pos: [4.2, 2.6, -0.4], target: [0, 1, 1.6], fov: 46};
    }
  }
  // dominoes
  const dims = (sim.geometry as {dims: {h: number; x: number}[]}).dims;
  const hits = sim.events.filter((x) => x.type === 'hit').sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  const giant = dims[dims.length - 1];
  const wide: Cam = {pos: [3.6, 2.3, 9.8], target: [3.6, 1.15, 0], fov: 45};
  switch (sp.shot) {
    case 'hook':
      return {pos: L([giant.x + 3.0, 0.55, 6.6], [giant.x + 2.6, 0.5, 6.0], e), target: [giant.x + 1.3, 1.4, 0], fov: 50};
    case 'intro': {
      // macro on tiny #1, then a sweep along the row to the giant, then hold wide
      const tq = (vt - sp.from) / (sp.to - sp.from);
      const macro: Cam = {pos: [-0.14 + 0.03 * tq, 0.055, 0.3], target: [0.06, 0.028, 0], fov: 30};
      const a = 2.7 / (sp.to - sp.from);
      const b = 6.3 / (sp.to - sp.from);
      if (tq < a) return macro;
      const k = easeOut(Math.min(1, (tq - a) / (b - a)));
      const drift = Math.max(0, (tq - b) / (1 - b));
      const w: Cam = {pos: [wide.pos[0] + 0.6 * drift, wide.pos[1], wide.pos[2] - 0.8 * drift], target: wide.target, fov: wide.fov};
      // move in log-distance so the tiny→giant sweep feels even
      const lp = (x: number, y: number) => x + (y - x) * k;
      return {pos: [lp(macro.pos[0], w.pos[0]), Math.exp(lp(Math.log(macro.pos[1]), Math.log(w.pos[1]))), Math.exp(lp(Math.log(macro.pos[2]), Math.log(w.pos[2])))], target: [lp(macro.target[0], w.target[0]), Math.exp(lp(Math.log(macro.target[1]), Math.log(w.target[1]))), 0], fov: lp(macro.fov, w.fov)};
    }
    case 'reveal': {
      // follow the wave of falling dominoes: continuous index between hit times
      let k = 0;
      if (hits.length && st > 0) {
        if (st < hits[0].t) k = st / hits[0].t;
        else {
          k = hits.length;
          for (let i = 1; i < hits.length; i++) {
            if (st < hits[i].t) {
              k = i + (st - hits[i - 1].t) / (hits[i].t - hits[i - 1].t);
              break;
            }
          }
          if (k >= hits.length) k = Math.min(dims.length - 1 + 0.6, hits.length + (st - hits[hits.length - 1].t) * 0.6);
        }
      }
      const kk = Math.min(dims.length - 1, k);
      const i0 = Math.floor(kk);
      const i1 = Math.min(dims.length - 1, i0 + 1);
      const f = kk - i0;
      const x = dims[i0].x + (dims[i1].x - dims[i0].x) * f;
      const h = Math.exp(Math.log(dims[i0].h) + (Math.log(dims[i1].h) - Math.log(dims[i0].h)) * f) * (1 + 0.25 * Math.max(0, k - (dims.length - 1)));
      // once the giant is down, settle on the whole fallen row
      const lastLand = Math.max(...sim.events.filter((x) => x.type === 'impact').map((x) => x.t));
      const settle = ease(Math.max(0, Math.min(1, (st - lastLand + 0.6) / 1.4)));
      const live: Cam = {pos: [x - 0.2 * h, 0.75 * h + 0.03, 2.5 * h + 0.25], target: [x + 0.55 * h, 0.42 * h, 0], fov: 42};
      const end: Cam = {pos: [giant.x - 0.5, 2.6, 8.5], target: [giant.x + 0.6, 0.3, 0], fov: 44};
      return {pos: L(live.pos, end.pos, settle), target: L(live.target, end.target, settle), fov: live.fov + (end.fov - live.fov) * settle};
    }
    case 'replay':
      return {pos: L([giant.x - 2.4, 0.4, 6.4], [giant.x - 1.6, 0.35, 5.6], e), target: L([giant.x + 0.4, 1.9, 0], [giant.x + 1.6, 0.8, 0], e), fov: 50};
    case 'outro':
      return {pos: L([4.6, 2.4, 10.8], [5.6, 2.8, 11.6], e), target: L([5.6, 0.9, 0], [7.6, 1.0, 0], why), fov: 44};
    default:
      return {pos: L([5.2, 2.6, 11.5], [5.6, 3.6, 12.5], e), target: [5.6, 0.9, 0], fov: 46};
  }
};
