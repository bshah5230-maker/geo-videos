// Ink look: a hand-drawn 2D style made from 3D. Every mesh gets two-tone (cel) shading and an ink outline whose
// thickness wobbles along the stroke; large surfaces get a painted texture; the backdrop is a painted sky.
// Optional "mono": everything goes grey except chosen hues. Scene content (objects, characters, cameras) is props.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {useFrame, useThree} from '@react-three/fiber';
import {ThreeCanvas} from '@remotion/three';
import {AbsoluteFill, CalculateMetadataFunction, continueRender, delayRender, useCurrentFrame} from 'remotion';
import {mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {HostPilot, type HostConfig} from '../puzzles/HostPilot';
import {Fx} from '../show/Show';
import {StoveModel, type StoveChar, type StoveFace} from './Stove';

type V3 = [number, number, number];
export type InkObj = {
  kind: 'box' | 'rbox' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'cup' | 'chair' | 'wrench' | 'hammer' | 'dial' | 'sign' | 'rope' | 'beam' | 'lever' | 'spark' | 'flame' | 'rock' | 'cutwall'
    | 'tube' | 'window' | 'stairs' | 'wheel' | 'quad' | 'slab' | 'motes' | 'sheet'
    | 'tufts' | 'ribbon' | 'poly' | 'lathe';
  pos?: V3; rot?: V3; scale?: V3 | number; color?: string; glow?: number; paint?: boolean; ink?: boolean; opacity?: number;
  tex?: TexKind; rep?: [number, number]; // surface wear texture and how often it repeats
  from?: string; to?: string; sag?: number; len?: number; snapT?: number; // rope between two named anchors ('beltL', 'handle'); len = rope length (slack below it), snapT = when it snaps tight
  seg?: [number, number]; // window panes (cols, rows) / stairs steps
  noCast?: boolean; // casts no shadow (big far shapes, hollows)
  smooth?: boolean; // keeps its own smooth shading (no cel bands): big soft hollows and hills
  around?: number; // lathe: segments around (more = smoother light bands on big round shapes)
  group?: string; // parts with the same group are inked as one shape (no lines between them)
  crisp?: boolean; // keep sharp in the 2D pass (no brush, e.g. a dial that must stay readable)
  hole?: [number, number][]; // slab: outline of a hole cut through it (x, y in the slab's plane)
  imgRot?: V3; // sphere with arc + img: the picture's ball is turned by this (Euler) relative to the mesh
  touch?: [number, number][]; // contact check: during these times a hand must touch it (nothing a character uses moves by itself)
  rest?: [number, number][]; // contact check: during these times it must rest on the ground (no hovering)
  outline?: [number, number][]; h?: number; // poly: flat outline (x, z) at height h (bend = radius of the ball it follows)
  profile?: [number, number][]; // lathe: [radius, y] profile spun round y
  keys?: {t: number; pos?: V3; rot?: V3; scale?: V3}[]; // animated objects (character clock)
  bend?: number; flutter?: number;
  vis?: [number, number]; // only there between these times (character clock)
  noContact?: boolean; shake?: number; wind?: number; lid?: number; // rope to a handle: radius of the lid edge it passes over (0 = straight) // effects (sparks, cracks, steam) are left out of the contact check
  via?: V3[]; // rope: passes over these points (e.g. thrown over a beam), pulled straight between them // sheet: how far the paper curls and how fast it flutters
  attach?: string; attachT?: number; attachOff?: V3; attachRot?: boolean; // attachRot: also turns with the anchor (offset and rot in the anchor's own frame) // held: follows a named anchor (e.g. 'handR') from attachT on
  anchor?: string; // this object is a named anchor (e.g. the free end of a rope, moved by its keys)
  dialKeys?: {t: number; value: number; text: string}[]; // a dial that changes during the shot
  coil?: {at: V3; r?: number}; // rope: spare length lies coiled on the floor here, and pays out as the ends move apart
  seed?: number; // flame: which ragged shape; rock: which lumps
  arc?: number[]; // sphere: only this slice (phiStart, phiLength[, thetaStart, thetaLength]), e.g. one half of a ball, a cap or a bowl (seen from both sides); size [r, widthSegs, heightSegs]
  rough?: number; // material roughness (0 shiny .. 1 matte)
  flat?: boolean; // rock: faceted
  tufts?: {n: number; h: number; w?: number; ball: [number, number, number, number]; area: [number, number, number, number]; colors: string[]; seed?: number; lean?: number;
           avoid?: [number, number, number][]; heads?: {every: number; r: number; colors: string[]}}; // kind 'tufts': grass blades scattered on a ball (centre xyz, radius) over an area (lon0, lon1, lat0, lat1 in degrees: lon from +y toward +x, lat toward +z); avoid = [lon, lat, radius deg] clear spots; heads = flower heads on some blades
  etex?: TexKind; eglow?: number; ecolor?: string; // sphere: an emissive texture (e.g. glowing cracks), its strength and colour
  soft?: boolean; // flame: a clean soft round glow (a halo) instead of a flame
  disc?: boolean; // flame: a perfectly round solid disc that always faces the camera (never stretched by a wide lens)
  img?: string; eimg?: string; // sphere: a picture as its colour map (URL or data URI), and one as its glow map
  ribbon?: {pts: V3[]; h: number; up?: V3}; // kind 'ribbon': a soft glowing band hanging from a curve (light curtains, speed streaks); h = height
  rig?: string; // move with this rig (props.rigs): pos/rot are then local to the rig
  puff?: boolean; // flame: a thick round cloud (steam, smoke) instead of a flame; drawn solid, not as added light
  mono?: boolean; // flame: a neutral glow that keeps the given colour (cold light, mist)
  twoSided?: boolean; // sign: the same face on the back (a hanging sign)
  motes?: {n: number; box: [V3, V3]; vel: V3; size?: number; seed?: number}; // kind 'motes': dust carried by the wind
  size?: number[]; // kind-specific sizes
  points?: V3[]; // rope path
  text?: string; value?: number; // dial; sign text
  lit?: boolean; textColor?: string; glowKeys?: {t: number; i: number}[]; unlit?: boolean; // sign: lit letters (a light box) or painted ones, its light over time (flicker, dying); sheet: unlit (white both sides)
  pulse?: {n?: number; period?: number; size?: number; color?: string; glow?: number}; // tube: weak lights running along it
  inner?: string; // cutwall: colour of the cut face
};
export type TexKind = 'metal' | 'rust' | 'brick' | 'concrete' | 'wood' | 'grime' | 'plaster' | 'cloth' | 'crack' | 'frost' | 'grass' | 'tiles' | 'water' | 'leaves' | 'bark' | 'embers' | 'embersGlow' | 'snow';
export type Companion = {at: V3; rot?: V3; s?: number; design: {body: string; band: string; glow: string; eye: string; pupil: string; foot: string; glowLight?: number}; face: {brow: number; browY?: number; pupil?: number; look?: [number, number]}; lean?: number; feet?: [number, number]};
export type InkProps = {
  brush3d?: boolean; // paint brush strokes into the surface textures (for moving shots)
  w: number; h: number; seconds?: number; fps?: number;
  cam: {pos: V3; target: V3; fov: number};
  sky: {top: string; bottom: string; strokes: string[]; clouds?: number; plain?: boolean};
  ambient: {sky: string; ground: string; i: number};
  lights: {kind: 'dir' | 'spot' | 'point'; pos: V3; target?: V3; color: string; i: number; angle?: number; penumbra?: number; shadow?: boolean; dist?: number; iKeys?: {t: number; i: number}[]}[];
  ambientKeys?: {t: number; k: number}[];   // multiplies the ambient light over time (a room going dark, then warm again)
  objects: InkObj[];
  host?: HostConfig;
  companion?: Companion;
  stove?: StoveChar | StoveChar[];
  ink?: {px?: number; color?: string; wobble?: number};
  mono?: {keep: [number, number][]; sat?: number}; // keep hue ranges (degrees) in colour, the rest grey
  exposure?: number; bloom?: number; fog?: {color: string; near: number; far: number};
  // render passes for the 2D ink pass: 'beauty' (colour), 'id' (flat colour per part), 'normal' (view normals), 'depth' (packed linear depth)
  pass?: 'beauty' | 'id' | 'normal' | 'depth' | 'char' | 'albedo';   // albedo: the flat authored colour of colour-locked parts (black elsewhere)
  // animation: camera keys (smooth, every frame); characters and props on their own clock (e.g. 12 fps)
  camKeys?: {t: number; pos: V3; target: V3; fov: number; track?: string}[]; charFps?: number;   // track: pos and target are offsets from that anchor (e.g. 'beltL')
  // render only a window of the full frame (fast re-renders of the part that moves): full size + per-frame offset
  view?: {full: [number, number]; keys: {f: number; off: [number, number]}[]};
  // leave out what moves (characters, ropes, animated objects, motes): for a background rendered once per locked shot
  hideMoving?: boolean; fx?: boolean;
  frameMap?: number[];
  contactCheck?: boolean; // log every frame where characters, ropes or moving props go inside each other // render only these frames of the shot, in order (skip frames that would repeat)
  groundBall?: [number, number, number, number];   // the ground is a ball (centre xyz, radius): the character's lowest point is kept on its surface
  rigs?: RigDef[];   // groups of objects that move together (see InkObj.rig)
  skyR?: number;   // radius of the painted sky dome (default 150 m); bigger for very wide or far shots
  floor?: boolean;   // false: no flat floor at y = 0 (characters stand on curved or raised ground; nothing is pushed up to y = 0)
  hostPath?: {t: number; at: V3; yaw?: number; pitch?: number; roll?: number; lift?: number; lin?: boolean}[];
  stoveKeys?: {t: number; at?: V3; rot?: V3; face?: Partial<StoveFace>}[]; outline?: boolean; tones?: number[]; depthRange?: [number, number]; shadowSpan?: number; // half size (m) of the area sun shadows cover (default 17)
};

// ---------------------------------------------------------------- keyframe helpers
const seg = <K extends {t: number}>(ks: K[], t: number): [K, K, number] => {
  if (t <= ks[0].t) return [ks[0], ks[0], 0];
  for (let i = 0; i < ks.length - 1; i++) if (t <= ks[i + 1].t) return [ks[i], ks[i + 1], (t - ks[i].t) / Math.max(1e-6, ks[i + 1].t - ks[i].t)];
  const l = ks[ks.length - 1]; return [l, l, 0];
};
const sm = (u: number) => u * u * (3 - 2 * u);
const lerpN = (a: number, b: number, u: number) => a + (b - a) * u;
const lerpV = (a: V3, b: V3, u: number): V3 => [lerpN(a[0], b[0], u), lerpN(a[1], b[1], u), lerpN(a[2], b[2], u)];
// Catmull-Rom through key positions: smooth, no stops at the keys (for the camera and flight paths).
// Tangents are measured in time (keys need not be evenly spaced); a hold (two equal keys) does not move at all, and a
// jump (two keys at the same time, e.g. a cut) is a break: neither side bends the other, so nothing drifts or overshoots.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const crV = (ks: any[], get: (k: any) => V3, t: number): V3 => {
  const n = ks.length;
  if (t <= ks[0].t) return get(ks[0]);
  if (t >= ks[n - 1].t) return get(ks[n - 1]);
  let i = 0; while (i < n - 2 && t > ks[i + 1].t) i++;
  const t1 = ks[i].t, t2 = ks[i + 1].t, h = Math.max(1e-6, t2 - t1), u = (t - t1) / h;
  const p1 = get(ks[i]), p2 = get(ks[i + 1]);
  const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
  if (d12 < 1e-5) return p1;
  const sp = d12 / h, dist = (a: V3, b: V3) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  // a neighbour reached much faster than this segment is a jump (a cut or a teleport): it must not bend this segment
  let hasL = i > 0 && ks[i].t - ks[i - 1].t > 1e-4, hasR = i + 2 < n && ks[i + 2].t - ks[i + 1].t > 1e-4;
  if (hasL && dist(get(ks[i - 1]), p1) / (ks[i].t - ks[i - 1].t) > 4 * sp + 0.5) hasL = false;
  if (hasR && dist(p2, get(ks[i + 2])) / (ks[i + 2].t - ks[i + 1].t) > 4 * sp + 0.5) hasR = false;
  const p0 = hasL ? get(ks[i - 1]) : null, p3 = hasR ? get(ks[i + 2]) : null;
  const t0 = hasL ? ks[i - 1].t : t1, t3 = hasR ? ks[i + 2].t : t2;
  const tan = (a: V3 | null, b: V3, c: V3 | null, ta: number, tc: number, k: number) => {
    if (!a || !c) return (p2[k] - p1[k]) / h * (a || c ? 1 : 0);   // at a break: one-sided start/stop (soft)
    return (c[k] - a[k]) / Math.max(1e-6, tc - ta);
  };
  const out: V3 = [0, 0, 0];
  const h00 = 2 * u ** 3 - 3 * u ** 2 + 1, h10 = u ** 3 - 2 * u ** 2 + u, h01 = -2 * u ** 3 + 3 * u ** 2, h11 = u ** 3 - u ** 2;
  for (let k = 0; k < 3; k++) {
    const m1 = hasL ? tan(p0, p1, p2, t0, t2, k) : 0, m2 = hasR ? tan(p1, p2, p3, t1, t3, k) : 0;
    out[k] = h00 * p1[k] + h10 * h * m1 + h01 * p2[k] + h11 * h * m2;
  }
  return out;
};
const stoveAt = (base: StoveChar, ks: NonNullable<InkProps['stoveKeys']>, t: number): StoveChar => {
  // each field is eased between the keys that set it
  const out: StoveChar = {...base, face: {...base.face}};
  const num = (get: (k: (typeof ks)[number]) => number | undefined) => {
    const have = ks.filter((k) => get(k) !== undefined);
    if (!have.length) return undefined;
    const [a, b, u] = seg(have, t); return lerpN(get(a)!, get(b)!, sm(u));
  };
  const vec = (get: (k: (typeof ks)[number]) => V3 | undefined) => {
    const have = ks.filter((k) => get(k) !== undefined);
    if (!have.length) return undefined;
    const [a, b, u] = seg(have, t); return lerpV(get(a)!, get(b)!, sm(u));
  };
  const at = vec((k) => k.at); if (at) out.at = at;
  const rot = vec((k) => k.rot); if (rot) out.rot = rot;
  for (const f of ['lid', 'low', 'brow', 'browY', 'browW', 'pupil', 'fire', 'lean', 'tilt', 'squash'] as const) {
    const v = num((k) => k.face?.[f] as number | undefined); if (v !== undefined) (out.face as Record<string, unknown>)[f] = v;
  }
  const lx = num((k) => k.face?.look?.[0]), ly = num((k) => k.face?.look?.[1]);
  if (lx !== undefined && ly !== undefined) out.face.look = [lx, ly];
  // discrete fields come from the last key passed
  const last = [...ks].reverse().find((k) => k.t <= t) ?? ks[0];
  for (const f of ['fireMood', 'fireRound'] as const) {
    const k = [...ks].reverse().find((q) => q.t <= t && q.face?.[f] !== undefined);
    if (k) (out.face as Record<string, unknown>)[f] = k.face![f];
  }
  void last;
  // alive between keys: slow breathing, blinks every ~2.6 s, a small fire flicker (on the character clock)
  out.face.squash = (out.face.squash ?? 0) + 0.012 * Math.sin(t * Math.PI * 2 * 0.45);
  let bl = 0; for (let b = 0.7; b < t + 0.2; b += 2.6) bl = Math.max(bl, 1 - Math.abs(t - b) / 0.09);
  out.face.lid = Math.max(out.face.lid ?? 0, Math.min(0.92, bl));
  out.face.fire = (out.face.fire ?? 1) * (1 + 0.05 * Math.sin(t * 17.3) + 0.03 * Math.sin(t * 7.1));
  return out;
};

// ---------------------------------------------------------------- textures
const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void, seed = 1) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  draw(c.getContext('2d')!, rnd);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};
// soft brush mottling (multiplies the surface colour): reads as paint, not as a texture photo
let paintT: THREE.Texture | null = null;
const paintTex = () =>
  (paintT ??= canvasTex(512, 512, (g, rnd) => {
    g.fillStyle = '#ececec'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * 512, y = rnd() * 512, l = 40 + rnd() * 120, a = rnd() * Math.PI;
      const v = 205 + rnd() * 50;
      g.strokeStyle = `rgba(${v},${v},${v},0.35)`;
      g.lineWidth = 8 + rnd() * 22; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }, 11));
// wear textures (near-white, multiplied with the object colour): stains, scratches, streaks, mortar, grain
const texCache: Record<string, THREE.Texture> = {};
export const inkOpts = {brush3d: false};
const wearTex = (k: TexKind) => (texCache[k + (inkOpts.brush3d ? '+b' : '')] ??= canvasTex(512, 512, (g, rnd) => {
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 512, 512);
  const blot = (n: number, r0: number, r1: number, col: () => string) => {
    for (let i = 0; i < n; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = r0 + rnd() * (r1 - r0);
      g.fillStyle = col(); g.beginPath(); g.ellipse(x, y, r, r * (0.4 + rnd() * 0.8), rnd() * 3, 0, Math.PI * 2); g.fill();
    }
  };
  const streaks = (n: number, a: number) => {
    for (let i = 0; i < n; i++) {
      const x = rnd() * 512, y = rnd() * 300, l = 60 + rnd() * 260;
      const gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, `rgba(60,45,35,${a})`); gr.addColorStop(1, 'rgba(60,45,35,0)');
      g.fillStyle = gr; g.fillRect(x, y, 3 + rnd() * 10, l);
    }
  };
  if (k === 'brick') {
    g.fillStyle = '#d9d2cc'; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 16; r++) for (let c = -1; c < 5; c++) {
      const v = 200 + rnd() * 55, x = c * 128 + (r % 2) * 64 + 4, y = r * 32 + 4;
      g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.95})`; g.fillRect(x, y, 120, 24);
    }
    blot(120, 4, 20, () => `rgba(40,30,25,${0.05 + rnd() * 0.1})`); streaks(20, 0.25);
  } else if (k === 'crack') {   // dry cracked ground: plates with dark cracks between them
    for (let i = 0; i < 26; i++) {
      let x = rnd() * 512, y = rnd() * 512; g.strokeStyle = `rgba(30,18,10,${0.55 + rnd() * 0.35})`; g.lineWidth = 1.5 + rnd() * 3.5;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 7; j++) { x += (rnd() - 0.5) * 120; y += (rnd() - 0.5) * 120; g.lineTo(x, y); }
      g.stroke();
    }
    blot(60, 10, 40, () => `rgba(80,40,20,${0.05 + rnd() * 0.1})`);
  } else if (k === 'frost') {   // frost: white streaks and thin pale cracks
    for (let i = 0; i < 60; i++) {
      const x = rnd() * 512, y = rnd() * 512, l = 30 + rnd() * 140, a = rnd() * 3;
      g.strokeStyle = `rgba(255,255,255,${0.25 + rnd() * 0.4})`; g.lineWidth = 1 + rnd() * 5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    for (let i = 0; i < 14; i++) {
      let x = rnd() * 512, y = rnd() * 512; g.strokeStyle = 'rgba(60,90,130,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); for (let j = 0; j < 5; j++) { x += (rnd() - 0.5) * 90; y += (rnd() - 0.5) * 90; g.lineTo(x, y); } g.stroke();
    }
  } else if (k === 'embers' || k === 'embersGlow') {   // scorched ground with a network of cracks; 'embersGlow' = the same cracks, bright on black (an emissive map)
    const glow = k === 'embersGlow';
    g.fillStyle = glow ? '#000000' : '#8a8078'; g.fillRect(0, 0, 512, 512);
    if (!glow) blot(40, 20, 80, () => `rgba(30,20,15,${0.08 + rnd() * 0.1})`); else for (let i = 0; i < 40; i++) { rnd(); rnd(); rnd(); rnd(); rnd(); }
    for (let i = 0; i < 18; i++) {
      let x = rnd() * 512, y = rnd() * 512; const segs: [number, number][] = [[x, y]];
      for (let j = 0; j < 7; j++) { x += (rnd() - 0.5) * 110; y += (rnd() - 0.5) * 110; segs.push([x, y]); }
      const w = 2 + rnd() * 5;
      g.lineJoin = 'round'; g.lineCap = 'round';
      if (glow) { g.strokeStyle = 'rgba(255,170,80,0.35)'; g.lineWidth = w * 3.2; g.beginPath(); segs.forEach(([a, b], q) => (q ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke();
                  g.strokeStyle = 'rgba(255,230,150,1)'; g.lineWidth = w; g.beginPath(); segs.forEach(([a, b], q) => (q ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke(); }
      else { g.strokeStyle = 'rgba(25,10,5,0.9)'; g.lineWidth = w * 1.6; g.beginPath(); segs.forEach(([a, b], q) => (q ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke(); }
    }
  } else if (k === 'snow') {   // snow: soft white drifts with faint blue hollows and a few sparkles
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 512);
    blot(50, 30, 110, () => `rgba(150,180,220,${0.05 + rnd() * 0.08})`);
    for (let i = 0; i < 60; i++) { const x = rnd() * 512, y = rnd() * 512; g.strokeStyle = `rgba(170,195,230,${0.1 + rnd() * 0.15})`; g.lineWidth = 2 + rnd() * 6; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 40, y - 8, x + 80 + rnd() * 60, y + rnd() * 6); g.stroke(); }
  } else if (k === 'grass') {   // turf: dense short blade strokes, light and dark
    g.fillStyle = '#e4e4e4'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * 512, y = rnd() * 512, l = 6 + rnd() * 16, a = -Math.PI / 2 + (rnd() - 0.5) * 0.9, v = rnd();
      g.strokeStyle = v < 0.5 ? `rgba(20,40,10,${0.12 + rnd() * 0.2})` : `rgba(255,255,230,${0.15 + rnd() * 0.25})`; g.lineWidth = 1 + rnd() * 2;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    blot(30, 20, 70, () => `rgba(40,60,10,${0.04 + rnd() * 0.06})`);
  } else if (k === 'tiles') {   // tiles: overlapping rounded rows, each tile a little different
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 12; r++) for (let c = -1; c < 9; c++) {
      const v = 190 + rnd() * 60, x = c * 64 + (r % 2) * 32, y = r * 44;
      g.fillStyle = `rgb(${v},${v * 0.96},${v * 0.94})`; g.beginPath(); g.moveTo(x + 2, y); g.lineTo(x + 62, y); g.lineTo(x + 62, y + 34); g.quadraticCurveTo(x + 32, y + 52, x + 2, y + 34); g.closePath(); g.fill();
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x + 2, y + 30, 60, 6);
    }
  } else if (k === 'water') {   // calm water: long soft ripples and sparkles
    g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 180; i++) {
      const x = rnd() * 512, y = rnd() * 512, l = 20 + rnd() * 90;
      g.strokeStyle = rnd() < 0.5 ? `rgba(0,20,50,${0.08 + rnd() * 0.12})` : `rgba(255,255,255,${0.25 + rnd() * 0.35})`; g.lineWidth = 1 + rnd() * 3;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 3 - rnd() * 4, x + l, y); g.stroke();
    }
  } else if (k === 'leaves') {   // a leafy crown: many small leaf shapes, light on top, dark below
    g.fillStyle = '#d0d0d0'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 1400; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 5 + rnd() * 9, v = rnd();
      g.fillStyle = v < 0.45 ? `rgba(20,40,10,${0.18 + rnd() * 0.2})` : `rgba(255,255,220,${0.18 + rnd() * 0.3})`;
      g.beginPath(); g.ellipse(x, y, r, r * 0.5, rnd() * 3.14, 0, Math.PI * 2); g.fill();
    }
  } else if (k === 'bark') {   // bark: rough vertical grooves
    for (let i = 0; i < 160; i++) {
      const x = rnd() * 512, v = rnd() < 0.6;
      g.strokeStyle = v ? `rgba(40,25,15,${0.2 + rnd() * 0.3})` : 'rgba(255,240,220,0.15)'; g.lineWidth = 1 + rnd() * 4;
      g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + rnd() * 20 - 10, 170, x + rnd() * 20 - 10, 340, x + rnd() * 10 - 5, 512); g.stroke();
    }
  } else if (k === 'wood') {
    for (let i = 0; i < 90; i++) {
      const y = rnd() * 512, v = 150 + rnd() * 80;
      g.strokeStyle = `rgba(${v * 0.8},${v * 0.6},${v * 0.45},0.35)`; g.lineWidth = 1 + rnd() * 4;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(170, y + rnd() * 20 - 10, 340, y + rnd() * 20 - 10, 512, y + rnd() * 10 - 5); g.stroke();
    }
    blot(30, 6, 30, () => 'rgba(50,35,20,0.12)');
  } else if (k === 'cloth') {
    for (let i = 0; i < 512; i += 4) { g.fillStyle = `rgba(0,0,0,${0.03 + rnd() * 0.04})`; g.fillRect(i, 0, 2, 512); g.fillRect(0, i, 512, 2); }
    blot(30, 10, 50, () => 'rgba(60,50,40,0.08)');
  } else {
    // metal / rust / concrete / grime / plaster: mottling + stains + drips (+ scratches on metal, rust blooms on rust)
    blot(260, 8, 26, () => (rnd() < 0.6 ? `rgba(0,0,0,${0.025 + rnd() * 0.035})` : 'rgba(255,255,255,0.04)'));
    blot(60, 20, 70, () => `rgba(70,55,40,${0.05 + rnd() * 0.1})`);
    streaks(k === 'concrete' || k === 'plaster' ? 45 : 25, k === 'grime' ? 0.35 : 0.22);
    const dirt = g.createLinearGradient(0, 330, 0, 512);
    dirt.addColorStop(0, 'rgba(50,40,30,0)'); dirt.addColorStop(1, 'rgba(50,40,30,0.35)');
    g.fillStyle = dirt; g.fillRect(0, 330, 512, 182);
    if (k === 'metal' || k === 'rust') for (let i = 0; i < 120; i++) {
      const x = rnd() * 512, y = rnd() * 512, l = 8 + rnd() * 40, a = rnd() * 3;
      g.strokeStyle = `rgba(255,255,255,${0.1 + rnd() * 0.25})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    if (k === 'rust') blot(90, 10, 34, () => `rgba(${150 + rnd() * 50},${70 + rnd() * 30},${30},${0.25 + rnd() * 0.3})`);
    if (k === 'plaster') blot(40, 30, 90, () => 'rgba(255,255,255,0.12)');
  }
  if (inkOpts.brush3d && k !== 'cloth') {
    // brush strokes painted into the surface itself, so they move with it (no swimming on camera moves)
    const ang = rnd() * Math.PI;
    for (let i = 0; i < 520; i++) {
      const x = rnd() * 512, y = rnd() * 512, l = 22 + rnd() * 80, a = ang + (rnd() - 0.5) * 0.8;
      const warm = rnd() < 0.5, v = rnd() < 0.5 ? 255 : 120;
      g.strokeStyle = warm ? `rgba(${v},${v * 0.9},${v * 0.75},${0.12 + rnd() * 0.14})` : `rgba(${v * 0.85},${v * 0.85},${v},${0.1 + rnd() * 0.12})`;
      g.lineWidth = 5 + rnd() * 14; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rnd() - 0.5) * 10, y + Math.sin(a) * l * 0.5 + (rnd() - 0.5) * 10, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }
}, 17 + k.length));
const imgCache = new Map<string, THREE.Texture>();
const imgTex = (src: string) => {
  if (imgCache.has(src)) return imgCache.get(src)!;
  const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const h = delayRender('image texture', {timeoutInMilliseconds: 60000});
  const im = new Image(); im.onload = () => { t.image = im; t.needsUpdate = true; continueRender(h); }; im.onerror = () => continueRender(h); im.src = src;
  imgCache.set(src, t); return t;
};
const wearMap = (k?: TexKind, rep?: [number, number]) => {
  if (!k) return null;
  const t = wearTex(k).clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep?.[0] ?? 1, rep?.[1] ?? 1); t.needsUpdate = true;
  return t;
};
const gradTex = (tones: number[] = [120, 255]) => {
  const d = new Uint8Array(tones);
  const t = new THREE.DataTexture(d, tones.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
  return t;
};

// ---------------------------------------------------------------- the ink conversion (cel shading + outlines)
const outlineMat = (px: number, color: string, wobble: number, w: number, h: number) =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {px: {value: px}, res: {value: new THREE.Vector2(w, h)}, col: {value: new THREE.Color(color)}, wob: {value: wobble}},
    vertexShader: `
      attribute vec3 smoothNormal;
      uniform float px; uniform vec2 res; uniform float wob;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        float a=mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y);
        float b=mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y);
        return mix(a,b,f.z); }
      void main(){
        vec4 c = projectionMatrix * modelViewMatrix * vec4(position,1.0);
        vec4 n = projectionMatrix * modelViewMatrix * vec4(smoothNormal,0.0);
        vec3 wp = (modelMatrix * vec4(position,1.0)).xyz;
        // brush pressure: thick and thin along the stroke (like a hand-inked line), never zero
        float k = 0.45 + wob * (n3(wp*7.0)*1.1 + n3(wp*23.0)*0.45);
        vec2 d = normalize(n.xy + 1e-6) * px * k * 2.0 / res * c.w;
        c.xy += d;
        gl_Position = c;
      }`,
    fragmentShader: `uniform vec3 col; void main(){ gl_FragColor = vec4(col,1.0); }`,
  });

const toGreyKeep = (c: THREE.Color, mono?: InkProps['mono']) => {
  if (!mono) return c;
  const hsl = {h: 0, s: 0, l: 0};
  c.getHSL(hsl);
  const deg = hsl.h * 360;
  const keep = hsl.s > 0.18 && mono.keep.some(([a, b]) => (a <= b ? deg >= a && deg <= b : deg >= a || deg <= b));
  if (keep) return c;
  const l = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  return new THREE.Color(l, l, l).lerp(c, mono.sat ?? 0);
};

// Conversion is idempotent and runs every frame: animated parts may get fresh materials from React, and are
// converted again (cached per source material), so a moving scene keeps its look on every frame.
let gradCache: {key: string; t: THREE.Texture} | null = null;
const inkify = (root: THREE.Object3D, p: InkProps) => {
  const gk = (p.tones ?? []).join(',');
  if (!gradCache || gradCache.key !== gk) gradCache = {key: gk, t: gradTex(p.tones)};
  const grad = gradCache.t;
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !m.userData.inkSkip && !m.userData.isOutline) meshes.push(m);
  });
  for (const m of meshes) {
    // a part whose shape was rebuilt (new geometry) must get a new outline hull; the old hull would stay behind
    // as a dark ghost of the previous pose (the dark stripes that fanned out of moving parts)
    if (m.userData._ol) {
      const ol = m.children.find((c) => c.userData.isOutline) as THREE.Mesh | undefined;
      if (ol && ol.geometry !== m.geometry) { m.remove(ol); m.userData._ol = false; meshDone.delete(m); }
    }
    if (m.material === meshDone.get(m)) continue;
    const src = (matSrc.get(m.material as THREE.Material) ?? m.material) as THREE.MeshStandardMaterial;
    if (!src || (src as unknown as THREE.ShaderMaterial).isShaderMaterial) continue;
    if (!m.userData.inkKeepMat) {
      let nm = src.userData._toon as THREE.MeshToonMaterial | undefined;
      if (!nm) {
        const col = toGreyKeep(src.color ? src.color.clone() : new THREE.Color('#ffffff'), p.mono);
        const em = src.emissive ? toGreyKeep(src.emissive.clone(), p.mono) : new THREE.Color(0);
        nm = new THREE.MeshToonMaterial({
          color: col, gradientMap: grad, map: src.map ?? (m.userData.paint ? paintTex() : null), emissive: em, emissiveMap: src.emissiveMap ?? null,
          emissiveIntensity: src.emissiveIntensity ?? 0, alphaMap: src.alphaMap ?? null, transparent: src.transparent, opacity: src.opacity, alphaTest: src.alphaTest, side: src.side,
        });
        src.userData._toon = nm;
      }
      matSrc.set(nm, src); m.material = nm;
    }
    meshDone.set(m, m.material as THREE.Material);
    // ropes change shape every frame: a hull made once would stay behind as a dark ghost, so ropes get no hull
    if (m.userData._ol || m.userData.rope || p.outline === false || m.userData.ink === false || (src.transparent && src.opacity < 0.9) || src.alphaMap) continue;
    m.userData._ol = true;
    const oMat = outlineMat(p.ink?.px ?? 3.2, p.ink?.color ?? '#1b1426', p.ink?.wobble ?? 1, p.w, p.h);
    // outline hull from a welded copy: smooth normals so hard edges do not split the line
    const g = m.geometry.clone();
    g.deleteAttribute('uv'); g.deleteAttribute('uv1');
    const wg = mergeVertices(g.deleteAttribute('normal') as THREE.BufferGeometry, 1e-3);
    wg.computeVertexNormals();
    const welded = wg.getAttribute('normal');
    const key = (x: number, y: number, z: number) => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    const mp = new Map<string, number[]>();
    const wp = wg.getAttribute('position');
    for (let i = 0; i < wp.count; i++) mp.set(key(wp.getX(i), wp.getY(i), wp.getZ(i)), [welded.getX(i), welded.getY(i), welded.getZ(i)]);
    const og = m.geometry;
    const pos = og.getAttribute('position');
    const sn = new Float32Array(pos.count * 3);
    const on = og.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      const v = mp.get(key(pos.getX(i), pos.getY(i), pos.getZ(i))) ?? (on ? [on.getX(i), on.getY(i), on.getZ(i)] : [0, 1, 0]);
      sn[i * 3] = v[0]; sn[i * 3 + 1] = v[1]; sn[i * 3 + 2] = v[2];
    }
    og.setAttribute('smoothNormal', new THREE.BufferAttribute(sn, 3));
    const ol = new THREE.Mesh(og, oMat);
    ol.userData.isOutline = true;
    ol.renderOrder = -1;
    m.add(ol);
  }
};

// ---------------------------------------------------------------- passes for the 2D ink pass
const depthMat = (near: number, far: number) => new THREE.ShaderMaterial({
  uniforms: {n: {value: near}, f: {value: far}},
  vertexShader: `varying float vz; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vz = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform float n; uniform float f; varying float vz;
    void main(){ float d = clamp((vz - n) / (f - n), 0.0, 0.99999);
      vec3 e = fract(d * vec3(1.0, 255.0, 65025.0)); e -= e.yzx * vec3(1.0/255.0, 1.0/255.0, 0.0);
      gl_FragColor = vec4(e, 1.0); }`,
});
const auxCache: {dm?: THREE.ShaderMaterial; nm?: Map<number, THREE.ShaderMaterial>} = {};
const normalMat = (side: THREE.Side) => new THREE.ShaderMaterial({side,
  vertexShader: `varying vec3 vn; void main(){ vn = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `varying vec3 vn; void main(){ vec3 n = normalize(vn); if (!gl_FrontFacing) n = -n; gl_FragColor = vec4(n * 0.5 + 0.5, 1.0); }`});
// per-mesh pass bookkeeping kept outside userData: a part that re-renders gets a fresh userData object,
// which used to lose the 'already converted' mark, so the next frame converted the converted material again
// (colour-locked parts then dropped out of the albedo pass after the first frame, and ids changed every frame)
const meshDone = new WeakMap<THREE.Object3D, THREE.Material>();   // the material this mesh was last given by a pass
const matSrc = new WeakMap<THREE.Material, THREE.Material>();     // pass material -> the authored material it came from
const meshIdk = new WeakMap<THREE.Object3D, number>(); let auxK = 0;
const auxify = (root: THREE.Object3D, p: InkProps) => {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.isOutline) meshes.push(m); if ((o as THREE.Sprite).isSprite) o.visible = false; });   // sprites (flames) are pure light: no ink
  auxCache.dm ??= depthMat(p.depthRange?.[0] ?? 0.05, p.depthRange?.[1] ?? 60);
  root.traverse((o) => { if (o.userData.charRoot) o.traverse((c) => { c.userData.isChar = true; }); });
  root.traverse((o) => { if (o.userData.crispRoot) o.traverse((c) => { c.userData.crisp = true; }); });
  root.userData._k ??= 0;
  for (const m of meshes) {
    if (m.material === meshDone.get(m)) continue;
    const src = (matSrc.get(m.material as THREE.Material) ?? m.material) as THREE.Material & {blending?: number; opacity?: number; transparent?: boolean};
    if (m.userData.inkSkip || (src.blending === THREE.AdditiveBlending) || (src.transparent && (src.opacity ?? 1) < 0.5)) { m.visible = false; meshDone.set(m, m.material as THREE.Material); continue; }
    const side = (src as THREE.MeshStandardMaterial).side ?? THREE.FrontSide;
    let out: THREE.Material;
    if (p.pass === 'albedo') {
      // flat authored colour of the parts under a colourLock root (the grade later keeps their hue and caps their brightness);
      // self-lit parts (faces drawn as light, glows) are left out
      let lock = false; for (let q: THREE.Object3D | null = m; q; q = q.parent) if (q.userData.colorLock) { lock = true; break; }
      const sm = src as THREE.MeshStandardMaterial;
      const em = sm.emissive ? Math.max(sm.emissive.r, sm.emissive.g, sm.emissive.b) * (sm.emissiveIntensity ?? 1) : 0;
      const selfLit = !!sm.emissiveMap || ((sm as unknown as THREE.MeshBasicMaterial).isMeshBasicMaterial && !sm.map) || em > 0.6;
      if (lock && sm.color && sm.emissiveMap) {
        // a face drawn as light on a coloured plate (the visor): plate colour + the drawing, both as authored
        const vc = sm.color.clone().convertLinearToSRGB();
        out = new THREE.ShaderMaterial({side, uniforms: {vc: {value: new THREE.Vector3(vc.r, vc.g, vc.b)}, em: {value: sm.emissiveMap}, am: {value: sm.alphaMap ?? null}, k: {value: Math.min(1, sm.emissiveIntensity ?? 1)}, ha: {value: sm.alphaMap ? 1 : 0}},
          vertexShader: `varying vec2 vu; void main(){ vu = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
          fragmentShader: `uniform vec3 vc; uniform sampler2D em; uniform sampler2D am; uniform float k; uniform float ha; varying vec2 vu;
            void main(){ if (ha > 0.5 && texture2D(am, vu).g < 0.5) discard; vec3 e = texture2D(em, vu).rgb; gl_FragColor = vec4(clamp(vc + e * k, 0.0, 1.0), 1.0); }`});
      } else if (lock && sm.color && !selfLit) out = new THREE.MeshBasicMaterial({color: sm.color.clone(), map: sm.map ?? null, alphaMap: sm.alphaMap ?? null, transparent: !!sm.transparent, alphaTest: sm.alphaTest ?? 0, side, toneMapped: false});
      else out = new THREE.MeshBasicMaterial({color: '#000000', side, toneMapped: false});
    } else if (p.pass === 'char') {
      out = new THREE.MeshBasicMaterial({color: m.userData.isChar || m.userData.rope || m.userData.crisp ? '#ffffff' : '#000000', side, toneMapped: false});
    } else if (p.pass === 'id') {
      // the id is fixed the first time a mesh is seen, so it stays the same on every frame
      if (!meshIdk.has(m)) meshIdk.set(m, ++auxK);
      const gname = m.userData.inkGroup as string | undefined;
      let kk = meshIdk.get(m) as number; if (gname) { let gh = 0; for (const ch of gname) gh = (gh * 31 + ch.charCodeAt(0)) >>> 0; kk = 1000000 + (gh % 1000000); }
      if (m.userData.ink === false && !m.userData.pane) out = new THREE.MeshBasicMaterial({color: '#000000', side, toneMapped: false});
      else {
        const h = (kk * 2654435761) >>> 0;
        const mb = new THREE.MeshBasicMaterial({color: new THREE.Color(((h >>> 16) & 255) / 255, ((h >>> 8) & 255) / 255, (h & 255) / 255), side, toneMapped: false});
        mb.color.convertSRGBToLinear(); out = mb;
      }
    } else if (p.pass === 'normal') {
      out = normalMat(side);
    } else {
      out = auxCache.dm.clone(); (out as THREE.ShaderMaterial).side = side;
    }
    matSrc.set(out, src); m.material = out; meshDone.set(m, out);
  }
};
// beauty pass: tag the window panes and glow so the 2D pass can find light sources is not needed (taken from colour)

// ---------------------------------------------------------------- objects (plain shapes; props say what and where)
const M: React.FC<{c?: string; glow?: number; o?: number; t?: TexKind; r?: [number, number]; rough?: number; flat?: boolean; two?: boolean; et?: TexKind; eg?: number; ec?: string; img?: string; eimg?: string}> = ({c = '#ffffff', glow = 0, o = 1, t, r, rough, flat, two, et, eg = 1, ec = '#ff8a2a', img, eimg}) => {
  const map = useMemo(() => (img ? imgTex(img) : wearMap(t, r)), [t, r?.[0], r?.[1], img]); // eslint-disable-line react-hooks/exhaustive-deps
  const emap = useMemo(() => (eimg ? imgTex(eimg) : et ? wearMap(et, r) : null), [et, r?.[0], r?.[1], eimg]); // eslint-disable-line react-hooks/exhaustive-deps
  if (emap) return <meshStandardMaterial color={c} map={map} emissive={ec} emissiveMap={emap} emissiveIntensity={eg} transparent={o < 1} opacity={o} roughness={rough ?? 1} flatShading={!!flat} side={two ? THREE.DoubleSide : THREE.FrontSide} />;
  return <meshStandardMaterial color={c} map={map} emissive={glow ? c : '#000000'} emissiveIntensity={glow} transparent={o < 1} opacity={o} roughness={rough ?? 1} flatShading={!!flat} side={two ? THREE.DoubleSide : THREE.FrontSide} />;
};
type RigDef = {id: string; keys: {t: number; pos?: V3; rot?: V3; scale?: V3}[]; vis?: [number, number]; noContact?: boolean; touch?: [number, number][]; rest?: [number, number][]; colorLock?: boolean};   // colorLock: a character's own colours survive the grade (like the host)
// a rig: many objects that move together (a character built from parts): one keyed transform for all of them
const RigGroup: React.FC<{r: RigDef; children?: React.ReactNode}> = ({r, children}) => {
  const t = inkClock.t; let pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], sc: V3 = [1, 1, 1];
  const hp = r.keys.filter((k) => k.pos); if (hp.length) pos = crV(hp, (k) => k.pos!, t);
  const hr = r.keys.filter((k) => k.rot); if (hr.length) { const [a, b, u] = seg(hr, t); rot = lerpV(a.rot!, b.rot!, u); }
  const hs = r.keys.filter((k) => k.scale); if (hs.length) { const [a, b, u] = seg(hs, t); sc = lerpV(a.scale!, b.scale!, u); }
  return <group userData={{contact: r.noContact ? undefined : `rig:${r.id}`, contactMoving: true, touchCfg: r.touch, restCfg: r.rest, colorLock: !!r.colorLock}} position={pos} rotation={rot} scale={sc}>{children}</group>;
};
const Obj: React.FC<{o: InkObj; idx?: number; inRig?: boolean}> = ({o, idx, inRig}) => {
  let sc = typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : o.scale ?? [1, 1, 1];
  if (o.keys?.some((k) => k.scale)) { const hs = o.keys!.filter((k) => k.scale); const [a, b, u] = seg(hs, inkClock.t); sc = lerpV(a.scale!, b.scale!, u); }
  const sz = o.size ?? [];
  const ud = {paint: o.paint, ink: o.ink, inkGroup: o.group, crisp: o.crisp, ...(o.anchor ? {anchor: o.anchor} : {}), ...(o.smooth ? {inkKeepMat: true} : {})};
  const body = (() => {
    switch (o.kind) {
      case 'box': return <mesh userData={ud} castShadow={!o.noCast} receiveShadow><boxGeometry args={[sz[0] ?? 1, sz[1] ?? 1, sz[2] ?? 1]} /><M c={o.color} glow={o.glow} o={o.opacity} t={o.tex} r={o.rep} rough={o.rough} /></mesh>;
      case 'rbox': return <mesh userData={ud} castShadow receiveShadow><boxGeometry args={[sz[0] ?? 1, sz[1] ?? 1, sz[2] ?? 1, 2, 2, 2]} /><M c={o.color} glow={o.glow} t={o.tex} r={o.rep} /></mesh>;
      case 'plane': return <mesh userData={{...ud, ink: false}} receiveShadow rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[sz[0] ?? 10, sz[1] ?? 10]} /><M c={o.color} glow={o.glow} t={o.tex} r={o.rep} /></mesh>;
      case 'sphere': if (o.arc && o.img) return <ArcImgSphere o={o} ud={ud} />;
      case 'sphere': return <mesh userData={ud} castShadow receiveShadow><sphereGeometry args={o.arc ? [sz[0] ?? 0.5, sz[1] ?? 96, sz[2] ?? 64, o.arc[0], o.arc[1], o.arc[2] ?? 0, o.arc[3] ?? Math.PI] : [sz[0] ?? 0.5, 40, 28]} /><M c={o.color} glow={o.glow} o={o.opacity} t={o.tex} r={o.rep} rough={o.rough} two={!!o.arc} et={o.etex} eg={o.eglow} ec={o.ecolor} img={o.img} eimg={o.eimg} /></mesh>;
      case 'rock': return <RockMesh o={o} ud={ud} />;
      case 'cylinder': return <mesh userData={ud} castShadow={!o.noCast} receiveShadow><cylinderGeometry args={[sz[0] ?? 0.5, sz[1] ?? sz[0] ?? 0.5, sz[2] ?? 1, 36]} /><M c={o.color} glow={o.glow} o={o.opacity} t={o.tex} r={o.rep} rough={o.rough} /></mesh>;
      case 'cone': return <mesh userData={{...ud, ink: false}}><coneGeometry args={[sz[0] ?? 1, sz[1] ?? 2, 40, 1, true]} /><meshBasicMaterial color={o.color} transparent opacity={o.opacity ?? 0.2} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} /></mesh>;
      case 'torus': return <mesh userData={ud} castShadow={!o.noCast}><torusGeometry args={[sz[0] ?? 1, sz[1] ?? 0.1, 16, 64, sz[2] ?? Math.PI * 2]} /><M c={o.color} glow={o.glow} o={o.opacity} t={o.tex} r={o.rep} rough={o.rough} /></mesh>;
      case 'beam': return <mesh userData={{...ud, ink: false}}><cylinderGeometry args={[sz[0] ?? 0.02, sz[0] ?? 0.02, sz[1] ?? 1, 8]} /><meshBasicMaterial color={o.color} toneMapped={false} /></mesh>;
      case 'flame': return <FlameSprite o={o} />;
      case 'spark': return <mesh userData={{...ud, ink: false, inkSkip: true}} rotation={sz[1] ? [Math.PI / 2, 0, 0] : undefined}>{sz[1] ? <cylinderGeometry args={[sz[0], sz[0] * 0.4, sz[1], 6]} /> : <sphereGeometry args={[sz[0] ?? 0.03, (sz[0] ?? 0) > 1 ? 48 : 10, (sz[0] ?? 0) > 1 ? 32 : 8]} />}<meshBasicMaterial color={new THREE.Color(o.color).multiplyScalar(o.glow ?? 3)} toneMapped={false} /></mesh>;
      case 'cup': return (
        <group>
          <mesh userData={ud} castShadow><cylinderGeometry args={[0.055, 0.045, 0.11, 28, 1, true]} /><meshStandardMaterial color={o.color} side={THREE.DoubleSide} /></mesh>
          <mesh userData={ud} position={[0, -0.055, 0]}><cylinderGeometry args={[0.045, 0.045, 0.008, 28]} /><M c={o.color} /></mesh>
          <mesh userData={ud} position={[0.06, 0, 0]}><torusGeometry args={[0.028, 0.009, 10, 24]} /><M c={o.color} /></mesh>
        </group>);
      case 'chair': {
        const c = o.color;
        return (
          <group>
            <mesh userData={ud} position={[0, 0.45, 0]} castShadow><boxGeometry args={[0.45, 0.05, 0.45]} /><M c={c} /></mesh>
            <mesh userData={ud} position={[0, 0.75, -0.2]} castShadow><boxGeometry args={[0.45, 0.55, 0.05]} /><M c={c} /></mesh>
            {[[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]].map(([x, z], i) => (
              <mesh key={i} userData={ud} position={[x, 0.22, z]} castShadow><boxGeometry args={[0.04, 0.45, 0.04]} /><M c={c} /></mesh>
            ))}
          </group>);
      }
      case 'wrench': return (
        <group>
          <mesh userData={ud} castShadow><boxGeometry args={[0.36, 0.04, 0.025]} /><M c={o.color} /></mesh>
          <mesh userData={ud} position={[0.2, 0, 0]}><torusGeometry args={[0.045, 0.018, 10, 20, Math.PI * 1.5]} /><M c={o.color} /></mesh>
        </group>);
      case 'hammer': return (
        <group>
          <mesh userData={ud} castShadow><cylinderGeometry args={[0.018, 0.02, 0.34, 12]} /><M c={sz.length ? '#a8743c' : '#a8743c'} /></mesh>
          <mesh userData={ud} position={[0, 0.17, 0]} castShadow><boxGeometry args={[0.14, 0.05, 0.05]} /><M c={o.color} /></mesh>
        </group>);
      case 'lever': return (
        <group>
          <mesh userData={ud} castShadow><boxGeometry args={[0.5, 1.1, 0.4]} /><M c={o.color} /></mesh>
          <mesh userData={ud} position={[0, 0.62, 0.05]} rotation={[0.5, 0, 0]}><cylinderGeometry args={[0.03, 0.03, 0.5, 12]} /><M c="#9aa3ad" /></mesh>
          <mesh userData={ud} position={[0, 0.84, 0.17]}><sphereGeometry args={[0.07, 20, 14]} /><M c={sz[0] ? '#ff5a5a' : '#ff5a5a'} glow={0.4} /></mesh>
        </group>);
      case 'dial': return <Dial o={o} />;
      case 'sign': return <Sign o={o} />;
      case 'rope': return <Rope o={o} />;
      case 'cutwall': return <CutWall o={o} />;
      case 'tube': return <Tube o={o} />;
      case 'slab': return <Slab o={o} />;
      case 'poly': return <Poly o={o} ud={ud} />;
      case 'lathe': return <Lathe o={o} ud={ud} />;
      case 'motes': return <Motes o={o} />;
      case 'sheet': return <Sheet o={o} ud={ud} />;
      case 'tufts': return <Tufts o={o} />;
      case 'ribbon': return <Ribbon o={o} />;
      case 'quad': return <mesh userData={ud} receiveShadow castShadow><planeGeometry args={[sz[0] ?? 1, sz[1] ?? 1]} /><M c={o.color} glow={o.glow} t={o.tex} r={o.rep} /></mesh>;
      case 'wheel': {
        const R = sz[0] ?? 0.2;
        return (
          <group>
            <mesh userData={ud} castShadow><torusGeometry args={[R, R * 0.12, 12, 40]} /><M c={o.color} t={o.tex} /></mesh>
            {[0, 1, 2].map((i) => <mesh key={i} userData={ud} rotation={[0, 0, (i * Math.PI) / 3]}><boxGeometry args={[R * 2, R * 0.1, R * 0.1]} /><M c={o.color} /></mesh>)}
            <mesh userData={ud} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[R * 0.22, R * 0.22, R * 0.3, 20]} /><M c={o.color} /></mesh>
          </group>);
      }
      case 'window': {
        // frame grid with glowing panes (the light source of the room)
        const [W, H, f = 0.06] = [sz[0] ?? 2, sz[1] ?? 3, sz[2]];
        const [cols, rows] = o.seg ?? [3, 4];
        const bars: React.ReactNode[] = [];
        for (let i = 0; i <= cols; i++) bars.push(<mesh key={`c${i}`} userData={ud} position={[-W / 2 + (W * i) / cols, 0, 0.02]} castShadow><boxGeometry args={[f, H + f, f * 1.4]} /><M c={o.color} t="metal" /></mesh>);
        for (let j = 0; j <= rows; j++) bars.push(<mesh key={`r${j}`} userData={ud} position={[0, -H / 2 + (H * j) / rows, 0.02]} castShadow><boxGeometry args={[W + f, f, f * 1.4]} /><M c={o.color} t="metal" /></mesh>);
        return (
          <group>
            {bars}
            <mesh userData={{ink: false, inkKeepMat: true, pane: true}}><planeGeometry args={[W, H]} /><meshBasicMaterial color={new THREE.Color(o.inner ?? '#fff4dc').multiplyScalar(o.glow ?? 1.6)} toneMapped={false} /></mesh>
          </group>);
      }
      case 'stairs': {
        const [W, rise, run] = [sz[0] ?? 1.2, sz[1] ?? 0.2, sz[2] ?? 0.3];
        const n = o.seg?.[0] ?? 8;
        return (
          <group>
            {Array.from({length: n}, (_, i) => (
              <mesh key={i} userData={ud} position={[0, rise * (i + 0.5), -run * i]} castShadow receiveShadow><boxGeometry args={[W, rise, run]} /><M c={o.color} t={o.tex ?? 'metal'} /></mesh>
            ))}
            {[-1, 1].map((s) => <mesh key={s} userData={ud} position={[s * (W / 2 + 0.03), rise * n * 0.5 + 0.45, -run * (n - 1) * 0.5]} rotation={[Math.atan2(rise, run), 0, 0]} castShadow><boxGeometry args={[0.04, 0.04, Math.hypot(rise * n, run * n)]} /><M c={o.color} /></mesh>)}
          </group>);
      }
      default: return null;
    }
  })();
  let pos = o.pos, rot = o.rot;
  if (o.keys?.length) {
    const t = inkClock.t;
    const hp = o.keys.filter((k) => k.pos); if (hp.length) pos = crV(hp, (k) => k.pos, t);
    const hr = o.keys.filter((k) => k.rot); if (hr.length) { const [a, b, u] = seg(hr, t); rot = lerpV(a.rot!, b.rot!, u); }
  }
  return <group userData={{touchCfg: o.touch, restCfg: o.rest, attachCfg: o.attach ? o : undefined, contact: inRig || o.noContact || o.kind === 'motes' || o.kind === 'cone' || o.kind === 'spark' ? undefined : `obj${idx ?? ''}:${o.kind}`, contactMoving: !!(o.keys?.length || o.attach), contactAttached: o.attach}} position={pos} rotation={rot ? [rot[0], rot[1], rot[2]] : undefined} scale={sc as V3}>{body}</group>;
};

const Dial: React.FC<{o: InkObj}> = ({o}) => {
  const R = o.size?.[0] ?? 1.2;
  let value = o.value ?? 0.3, text = o.text ?? '';
  if (o.dialKeys?.length) {
    const [a, b, u] = seg(o.dialKeys, inkClock.t);
    // the needle sinks with a little wobble; the number changes when the needle passes the halfway point
    const w = u > 0 && u < 1 ? Math.sin(u * Math.PI * 3) * 0.012 * (1 - u) : 0;
    value = lerpN(a.value, b.value, sm(u)) + w; text = u < 0.5 ? a.text : b.text;
  }
  const face = useMemo(() => canvasTex(1024, 1024, (g) => {
    g.fillStyle = '#f6eedb'; g.beginPath(); g.arc(512, 512, 500, 0, Math.PI * 2); g.fill();
    // scale arc: green -> amber -> red (no words, only the number)
    for (let i = 0; i <= 40; i++) {
      const a = Math.PI * (0.75 + 1.5 * (i / 40));
      const r0 = i % 5 === 0 ? 360 : 400;
      g.strokeStyle = i < 14 ? '#d8452f' : i < 26 ? '#e6a23c' : '#3aa16a';
      g.lineWidth = i % 5 === 0 ? 16 : 7;
      g.beginPath(); g.moveTo(512 + Math.cos(a) * r0, 512 + Math.sin(a) * r0); g.lineTo(512 + Math.cos(a) * 455, 512 + Math.sin(a) * 455); g.stroke();
    }
    // the number sits low in the gap under the scale, where the needle never passes
    g.fillStyle = '#231a2c'; g.font = 'bold 118px Anton, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 512, 880);
  }), [text]);
  const v = value; // 0..1 of the scale
  const ang = -(Math.PI * (0.75 + 1.5 * v)) ;
  return (
    <group userData={{crispRoot: true}}>
      <mesh userData={{ink: true}} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[R * 1.08, R * 1.08, 0.12, 64]} /><M c={o.color ?? '#3a3550'} /></mesh>
      {/* keyed by the number so a changed number remounts (converted materials are cached per source material) */}
      <mesh key={text} userData={{ink: false, inkKeepMat: false}} position={[0, 0, 0.065]}><circleGeometry args={[R, 64]} /><meshStandardMaterial map={face} /></mesh>
      <group position={[0, 0, 0.09]} rotation={[0, 0, ang - Math.PI / 2]}>
        <mesh userData={{ink: true}} position={[0, R * 0.38, 0]}><boxGeometry args={[R * 0.06, R * 0.8, 0.02]} /><M c="#d8452f" /></mesh>
      </group>
      <mesh userData={{ink: true}} position={[0, 0, 0.1]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[R * 0.08, R * 0.08, 0.04, 24]} /><M c="#231a2c" /></mesh>
    </group>
  );
};

// a metal sign with big letters: painted (dark plate, light paint, rivets) or lit (a light box: the letters glow)
// a soft, ragged tongue of flame: a camera-facing sprite (additive light, no outline), its own shape per seed
const flameTexCache = new Map<number, THREE.Texture>();
const raggedFlameTex = (seed: number, mono = false) => {
  const key = seed * 2 + (mono ? 1 : 0);
  if (flameTexCache.has(key)) return flameTexCache.get(key)!;
  const t = canvasTex(256, 512, (g, rnd) => {
    g.clearRect(0, 0, 256, 512);
    const img = g.createImageData(256, 512); const d = img.data;
    const ph = [rnd() * 6.3, rnd() * 6.3, rnd() * 6.3];
    for (let y = 0; y < 512; y++) for (let x = 0; x < 256; x++) {
      const v = y / 511, u = (x - 128) / 128;                 // v: 0 tip (top) .. 1 base
      const w = 0.18 + 0.75 * Math.pow(v, 0.7) * (1 - 0.35 * v);  // teardrop width, widest low down
      const rag = 0.16 * Math.sin(v * 17 + ph[0] + u * 3) + 0.1 * Math.sin(v * 41 + ph[1]) + 0.07 * Math.sin(v * 83 + ph[2] + u * 9);
      const e = Math.abs(u) / Math.max(0.05, w + rag * (1 - v * 0.6));
      const tip = Math.min(1, v * 6);                          // soft ragged tip
      let a = Math.max(0, 1 - e) ** 0.6 * tip * Math.min(1, (1 - v) * 8);
      a *= 0.75 + 0.25 * Math.sin(x * 0.11 + y * 0.07 + ph[0]);
      const core = Math.max(0, 1 - e * 1.6) * v;
      const i = (y * 256 + x) * 4;
      if (mono) { const l = Math.min(255, 170 + 85 * core); d[i] = l; d[i + 1] = l; d[i + 2] = l; }   // neutral glow: takes the object's colour as it is
      else { d[i] = 255; d[i + 1] = Math.min(255, 120 + 135 * core + 60 * (1 - v)); d[i + 2] = Math.min(255, 30 + 200 * core * core); }
      d[i + 3] = Math.min(255, a * 255);
    }
    g.putImageData(img, 0, 0);
  });
  flameTexCache.set(key, t); return t;
};
const puffTexCache = new Map<number, THREE.Texture>();
const puffTex = (seed: number) => {   // a thick round cloud: overlapping soft balls, lit from above
  if (puffTexCache.has(seed)) return puffTexCache.get(seed)!;
  const t = canvasTex(256, 256, (g, rnd) => {
    g.clearRect(0, 0, 256, 256);
    const balls = Array.from({length: 9}, (_, i) => { const a = rnd() * 6.28, r = i === 0 ? 0 : 30 + rnd() * 45; return [128 + Math.cos(a) * r, 140 + Math.sin(a) * r * 0.7, 38 + rnd() * 34] as const; });
    for (const [x, y, r] of balls) {   // shadowed underside first, then the lit top
      const gr = g.createRadialGradient(x - r * 0.25, y - r * 0.35, r * 0.1, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.7, 'rgba(215,222,232,0.97)'); gr.addColorStop(1, 'rgba(180,190,205,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  }, seed + 101);
  puffTexCache.set(seed, t); return t;
};
let discTexV: THREE.Texture | null = null;
const discTex = () => discTexV ??= canvasTex(512, 512, (g) => {
  g.clearRect(0, 0, 512, 512); const gr = g.createRadialGradient(256, 256, 236, 256, 256, 252);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.beginPath(); g.arc(256, 256, 252, 0, Math.PI * 2); g.fill();
});
let softTex: THREE.Texture | null = null;
const softGlowTex = () => softTex ??= canvasTex(256, 256, (g) => {
  g.clearRect(0, 0, 256, 256); const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
});
const ribbonTexs = new Map<number, THREE.Texture>();
const ribbonTex = (seed: number) => {   // a curtain of light: bright soft lower edge, fading up, with gentle vertical folds
  if (ribbonTexs.has(seed)) return ribbonTexs.get(seed)!;
  const t = canvasTex(512, 256, (g, rnd) => {
    g.clearRect(0, 0, 512, 256);
    const ph = Array.from({length: 5}, () => [rnd() * 6.28, 1 + rnd() * 4] as const);
    for (let x = 0; x < 512; x++) {
      let f = 0.55; for (const [a, k] of ph) f += 0.09 * Math.sin(a + (x / 512) * Math.PI * 2 * k);
      const side = Math.min(1, x / 60, (511 - x) / 60);
      const gr = g.createLinearGradient(0, 256, 0, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.08, `rgba(255,255,255,${0.95 * f * side})`); gr.addColorStop(0.35, `rgba(255,255,255,${0.45 * f * side})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x, 0, 1, 256);
    }
  }, seed + 7);
  ribbonTexs.set(seed, t); return t;
};
const Ribbon: React.FC<{o: InkObj}> = ({o}) => {
  const geo = useMemo(() => {
    const r = o.ribbon!; const curve = new THREE.CatmullRomCurve3(r.pts.map((q) => new THREE.Vector3(...q)));
    const n = 80, P: number[] = [], U: number[] = [], I: number[] = []; const up = new THREE.Vector3(...(r.up ?? [0, 1, 0])).normalize();
    for (let i = 0; i <= n; i++) {
      const q = curve.getPoint(i / n); P.push(q.x, q.y, q.z, q.x + up.x * r.h, q.y + up.y * r.h, q.z + up.z * r.h); U.push(i / n, 0, i / n, 1);
      if (i < n) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
  }, [o]);
  const tex = useMemo(() => ribbonTex(o.seed ?? 1), [o.seed]);
  return <mesh geometry={geo} userData={{ink: false, inkSkip: true}}><meshBasicMaterial map={tex} color={new THREE.Color(o.color ?? '#7affc0').multiplyScalar(o.glow ?? 1)} transparent opacity={o.opacity ?? 0.6} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} /></mesh>;
};
const FlameSprite: React.FC<{o: InkObj}> = ({o}) => {
  const tex = useMemo(() => (o.disc ? discTex() : o.soft ? softGlowTex() : o.puff ? puffTex(o.seed ?? 1) : raggedFlameTex(o.seed ?? 1, !!o.mono)), [o.seed, o.mono, o.puff, o.soft, o.disc]);
  const sz = o.size ?? [0.5, 1];
  const v = o.vis ?? [0, 1e9]; const u = Math.max(0, Math.min(1, (inkClock.t - v[0]) / Math.max(1e-3, v[1] - v[0])));
  const fade = o.vis ? Math.min(1, u * 6) * Math.min(1, (1 - u) * 2.5) : 1;   // swells in, burns out (only when it has a time range)
  return <sprite userData={{ink: false, inkSkip: true}} scale={[sz[0], sz[1] ?? sz[0] * 2, 1]}><spriteMaterial map={tex} color={new THREE.Color(o.color ?? '#ffffff').multiplyScalar(o.puff ? (o.glow ?? 1) : (o.glow ?? 1.6))} transparent opacity={(o.opacity ?? 0.9) * fade} blending={o.puff ? THREE.NormalBlending : THREE.AdditiveBlending} depthWrite={false} toneMapped={false} /></sprite>;
};
// a rough lump (rock, crystal chunk): a jittered icosahedron. size [radius, jitter 0..0.5, detail], squash via scale
// grass on a ball: one merged mesh of thin bent blades (no ink lines), optional flower heads
const Tufts: React.FC<{o: InkObj}> = ({o}) => {
  const geos = useMemo(() => {
    const t = o.tufts!; let sd = (t.seed ?? 1) * 7919 + 13; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    const [cx, cy, cz, R] = t.ball; const d2r = Math.PI / 180; const pal = t.colors.map((c) => new THREE.Color(c));
    const P: number[] = [], Cl: number[] = [], HP: number[] = [], HC: number[] = [];
    const hp = t.heads ? t.heads.colors.map((c) => new THREE.Color(c)) : [];
    for (let i = 0; i < t.n; i++) {
      const lo = (t.area[0] + rnd() * (t.area[1] - t.area[0])), la = (t.area[2] + rnd() * (t.area[3] - t.area[2]));
      if (t.avoid?.some(([a, b, r]) => (a - lo) ** 2 + (b - la) ** 2 < r * r)) continue;
      const L = lo * d2r, A = la * d2r;
      const n = new THREE.Vector3(Math.sin(L) * Math.cos(A), Math.cos(L) * Math.cos(A), Math.sin(A));
      const base = new THREE.Vector3(cx, cy, cz).addScaledVector(n, R - 0.01);
      const tx = new THREE.Vector3(Math.cos(L), -Math.sin(L), 0); const tz = new THREE.Vector3().crossVectors(tx, n).normalize();
      const ang = rnd() * Math.PI * 2; const side = tx.clone().multiplyScalar(Math.cos(ang)).addScaledVector(tz, Math.sin(ang));
      const h = t.h * (0.55 + rnd() * 0.9), w = (t.w ?? 0.03) * (0.7 + rnd() * 0.6);
      const lean = side.clone().cross(n).multiplyScalar((t.lean ?? 0.35) * h * (rnd() - 0.3));
      const a = base.clone().addScaledVector(side, -w / 2), b = base.clone().addScaledVector(side, w / 2), tip = base.clone().addScaledVector(n, h).add(lean);
      P.push(a.x, a.y, a.z, b.x, b.y, b.z, tip.x, tip.y, tip.z);
      const c = pal[Math.floor(rnd() * pal.length)]; const dk = c.clone().multiplyScalar(0.55);
      Cl.push(dk.r, dk.g, dk.b, dk.r, dk.g, dk.b, c.r, c.g, c.b);
      if (t.heads && i % t.heads.every === 0) {
        const hc = hp[Math.floor(rnd() * hp.length)]; const r = t.heads.r * (0.7 + rnd() * 0.6);
        const g = new THREE.OctahedronGeometry(r, 0); const pa = g.attributes.position;
        for (let k = 0; k < pa.count; k++) { HP.push(pa.getX(k) + tip.x, pa.getY(k) * 0.6 + tip.y, pa.getZ(k) + tip.z); HC.push(hc.r, hc.g, hc.b); }
      }
    }
    const mk = (p: number[], c: number[]) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.computeVertexNormals(); return g; };
    return [mk(P, Cl), HP.length ? mk(HP, HC) : null];
  }, [o]);
  return <group userData={{ink: false, inkSkip: true}}>
    <mesh userData={{ink: false, inkSkip: true}} geometry={geos[0]!} receiveShadow><meshStandardMaterial vertexColors side={THREE.DoubleSide} roughness={0.9} /></mesh>
    {geos[1] && <mesh userData={{ink: false, inkSkip: true}} geometry={geos[1]}><meshStandardMaterial vertexColors roughness={0.6} emissive={'#ffffff'} emissiveIntensity={0.08} /></mesh>}
  </group>;
};
const RockMesh: React.FC<{o: InkObj; ud: any}> = ({o, ud}) => {
  const geo = useMemo(() => {
    const sz = o.size ?? [];
    const g = new THREE.IcosahedronGeometry(sz[0] ?? 0.5, Math.round(sz[2] ?? 1));
    const pos = g.attributes.position; let sd = (o.seed ?? 1) * 9301 + 49297;
    const rnd = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
    const key = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(pos, i); const k = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
      if (!key.has(k)) key.set(k, 1 + ((rnd() - 0.5) * 2) * (sz[1] ?? 0.2));
      v.multiplyScalar(key.get(k)!); pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); return g;
  }, [o.size?.[0], o.size?.[1], o.size?.[2], o.seed]); // eslint-disable-line react-hooks/exhaustive-deps
  return <mesh userData={ud} castShadow receiveShadow geometry={geo}><M c={o.color} glow={o.glow} o={o.opacity} t={o.tex} r={o.rep} rough={o.rough} flat={o.flat ?? true} /></mesh>;
};
const Sign: React.FC<{o: InkObj}> = ({o}) => {
  const [w, h, d] = [o.size?.[0] ?? 1.6, o.size?.[1] ?? 0.45, o.size?.[2] ?? 0.06];
  const H = Math.round(1024 * h / w);
  const face = useMemo(() => canvasTex(1024, H, (g, rnd) => {
    g.fillStyle = o.color ?? '#2e2a3a'; g.fillRect(0, 0, 1024, H);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(0,0,0,${0.04 + rnd() * 0.06})`; g.fillRect(rnd() * 1024, rnd() * H, 2 + rnd() * 10, 1 + rnd() * 3); }   // wear
    g.strokeStyle = o.lit ? '#6a5a40' : 'rgba(255,240,210,0.5)'; g.lineWidth = Math.max(8, H * 0.05); g.strokeRect(H * 0.08, H * 0.08, 1024 - H * 0.16, H - H * 0.16);
    g.fillStyle = '#8a8070'; for (const [x, y] of [[H * 0.16, H * 0.2], [1024 - H * 0.16, H * 0.2], [H * 0.16, H * 0.8], [1024 - H * 0.16, H * 0.8]]) { g.beginPath(); g.arc(x, y, H * 0.045, 0, Math.PI * 2); g.fill(); }
    const txt = o.text ?? ''; let fs = H * 0.72; g.font = `bold ${fs}px Anton, sans-serif`;
    while (g.measureText(txt).width > 1024 * 0.8 && fs > 10) { fs -= 4; g.font = `bold ${fs}px Anton, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (o.lit) { g.shadowColor = o.textColor ?? '#ffcf7a'; g.shadowBlur = H * 0.12; }
    if (!o.lit) { g.fillStyle = o.textColor ?? '#f2dfb0'; g.fillText(txt, 512, H * 0.53); }
  }), [o.text, o.color, o.textColor, o.lit, H]);
  // lit sign: the letters alone are light (the face behind them stays a solid dark plate)
  const letters = useMemo(() => o.lit ? canvasTex(1024, H, (g) => {
    g.clearRect(0, 0, 1024, H);
    const txt = o.text ?? ''; let fs = H * 0.72; g.font = `bold ${fs}px Anton, sans-serif`;
    while (g.measureText(txt).width > 1024 * 0.8 && fs > 10) { fs -= 4; g.font = `bold ${fs}px Anton, sans-serif`; }
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = o.textColor ?? '#ffcf7a'; g.fillText(txt, 512, H * 0.53);
  }) : null, [o.text, o.textColor, o.lit, H]);
  return (
    <group userData={{crispRoot: true}}>
      <mesh userData={{ink: true}} castShadow><boxGeometry args={[w * 1.03, h * 1.06, d]} /><M c={o.lit ? '#3a3328' : '#4a4452'} /></mesh>
      <mesh userData={{ink: false, inkKeepMat: !!o.lit}} position={[0, 0, d / 2 + 0.004]}><planeGeometry args={[w, h]} />
        {o.lit ? <meshBasicMaterial map={face} toneMapped={false} /> : <meshStandardMaterial map={face} />}
      </mesh>
      {o.lit && letters && <mesh userData={{ink: false, inkKeepMat: true}} position={[0, 0, d / 2 + 0.008]}><planeGeometry args={[w, h]} />
        <meshBasicMaterial map={letters} transparent alphaTest={0.3} color={new THREE.Color('#ffffff').multiplyScalar(keyLin(o.glowKeys, inkClock.t, o.glow ?? 1.3))} toneMapped={false} /></mesh>}
      {o.twoSided && <group rotation={[0, Math.PI, 0]}>
        <mesh userData={{ink: false, inkKeepMat: !!o.lit}} position={[0, 0, d / 2 + 0.004]}><planeGeometry args={[w, h]} />
          {o.lit ? <meshBasicMaterial map={face} toneMapped={false} /> : <meshStandardMaterial map={face} />}
        </mesh>
        {o.lit && letters && <mesh userData={{ink: false, inkKeepMat: true}} position={[0, 0, d / 2 + 0.008]}><planeGeometry args={[w, h]} />
          <meshBasicMaterial map={letters} transparent alphaTest={0.3} color={new THREE.Color('#ffffff').multiplyScalar(keyLin(o.glowKeys, inkClock.t, o.glow ?? 1.3))} toneMapped={false} /></mesh>}
      </group>}
    </group>
  );
};

const Motes: React.FC<{o: InkObj}> = ({o}) => {
  const m = o.motes!;
  const g = useMemo(() => new THREE.IcosahedronGeometry(m.size ?? 0.012, 0), [m.size]);
  const base = useMemo(() => {
    let sd = m.seed ?? 5; const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    return Array.from({length: m.n}, () => [rnd(), rnd(), rnd(), rnd()]);
  }, [m.n, m.seed]);
  const t = inkClock.ct;
  const [lo, hi] = m.box;
  return (
    <group>
      {base.map(([a, b, c, k], i) => {
        const sp = 0.6 + k * 0.8;
        const y = lo[1] + ((b * (hi[1] - lo[1]) + m.vel[1] * sp * t) % (hi[1] - lo[1]) + (hi[1] - lo[1])) % (hi[1] - lo[1]);
        const x = lo[0] + a * (hi[0] - lo[0]) + m.vel[0] * sp * t + 0.05 * Math.sin(t * 2 + i);
        const z = lo[2] + c * (hi[2] - lo[2]) + m.vel[2] * sp * t;
        return <mesh key={i} geometry={g} position={[x, y, z]} userData={{ink: false, inkKeepMat: true}}><meshBasicMaterial color={o.color ?? '#ffe2b0'} toneMapped={false} /></mesh>;
      })}
    </group>
  );
};
// a flat slab (wall layer) W x H x T with an arbitrary hole; UVs in metres so a repeating texture keeps its scale
// a flat shape from an outline [[x, z], ...] lying on the ground at height h; with bend = R it follows a ball of radius R (drops by d²/2R)
const Poly: React.FC<{o: InkObj; ud: Record<string, unknown>}> = ({o, ud}) => {
  const pts = o.outline ?? [], h = o.h ?? 0, bend = o.bend ?? 0;
  const g = useMemo(() => {
    const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ShapeGeometry(sh, 1); const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getY(i); p.setXYZ(i, x, h - (bend > 0 ? (x * x + z * z) / (2 * bend) : 0), z); }
    p.needsUpdate = true; geo.computeVertexNormals(); return geo;
  }, [JSON.stringify(pts), h, bend]); // eslint-disable-line react-hooks/exhaustive-deps
  return <mesh userData={ud} geometry={g} receiveShadow><M c={o.color} glow={o.glow} o={o.opacity ?? 1} two /></mesh>;
};
// part of a ball wearing a whole-ball picture: its texture coordinates are those of the full ball, so the picture lines up with a full ball under it
const ArcImgSphere: React.FC<{o: InkObj; ud: Record<string, unknown>}> = ({o, ud}) => {
  const sz = o.size ?? [0.5]; const a = o.arc!;
  const g = useMemo(() => {
    const ps = a[0], pl = a[1], ts = a[2] ?? 0, tl = a[3] ?? Math.PI;
    const geo = new THREE.SphereGeometry(sz[0] ?? 0.5, sz[1] ?? 96, sz[2] ?? 64, ps, pl, ts, tl);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    if (o.imgRot) {   // the picture belongs to a ball turned by imgRot relative to this mesh: texture coordinates from each point's direction in that ball's frame
      const qi = new THREE.Quaternion().setFromEuler(new THREE.Euler(o.imgRot[0], o.imgRot[1], o.imgRot[2])).invert();
      const pos = geo.attributes.position as THREE.BufferAttribute; const d = new THREE.Vector3();
      for (let i = 0; i < uv.count; i++) {
        d.fromBufferAttribute(pos, i).normalize().applyQuaternion(qi);
        const th = Math.acos(Math.max(-1, Math.min(1, d.y))); let ph = Math.atan2(d.z, -d.x); if (ph < 0) ph += 2 * Math.PI;
        uv.setXY(i, ph / (2 * Math.PI), 1 - th / Math.PI);
      }
    } else for (let i = 0; i < uv.count; i++) uv.setXY(i, (ps + uv.getX(i) * pl) / (2 * Math.PI), 1 - (ts + (1 - uv.getY(i)) * tl) / Math.PI);
    uv.needsUpdate = true; return geo;
  }, [JSON.stringify(sz), JSON.stringify(a), JSON.stringify(o.imgRot)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (o.unlit) return <mesh userData={{...ud, inkKeepMat: true}} geometry={g}><UnlitImg img={o.img!} /></mesh>;   // a painted backdrop: its picture as it is, no light or shadow on it
  return <mesh userData={ud} geometry={g} castShadow={!o.noCast} receiveShadow><M c={o.color} glow={o.glow} o={o.opacity} rough={o.rough} two img={o.img} eimg={o.eimg} eg={o.eglow} ec={o.ecolor} /></mesh>;
};
const UnlitImg: React.FC<{img: string}> = ({img}) => {
  const map = useMemo(() => imgTex(img), [img]);
  return <meshBasicMaterial map={map} side={THREE.DoubleSide} toneMapped={false} />;
};
// a turned shape (a profile [[radius, y], ...] spun round the y axis)
const Lathe: React.FC<{o: InkObj; ud: Record<string, unknown>}> = ({o, ud}) => {
  const prof = o.profile ?? [];
  const g = useMemo(() => new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), o.around ?? 48), [JSON.stringify(prof), o.around]); // eslint-disable-line react-hooks/exhaustive-deps
  return <mesh userData={ud} geometry={g} castShadow={!o.noCast} receiveShadow><M c={o.color} glow={o.glow} t={o.tex} r={o.rep} rough={o.rough} two /></mesh>;
};
const Slab: React.FC<{o: InkObj}> = ({o}) => {
  const [Wd, Hd, T] = [o.size?.[0] ?? 4, o.size?.[1] ?? 3, o.size?.[2] ?? 0.2];
  const g = useMemo(() => {
    const sh = new THREE.Shape();
    sh.moveTo(-Wd / 2, 0); sh.lineTo(Wd / 2, 0); sh.lineTo(Wd / 2, Hd); sh.lineTo(-Wd / 2, Hd); sh.lineTo(-Wd / 2, 0);
    if (o.hole?.length) sh.holes.push(new THREE.Path(o.hole.map(([x, y]) => new THREE.Vector2(x, y))));
    const geo = new THREE.ExtrudeGeometry(sh, {depth: T, bevelEnabled: false});
    geo.translate(0, 0, -T / 2);
    return geo;
  }, [Wd, Hd, T, o.hole]);
  return <mesh userData={{paint: o.paint, inkGroup: o.group}} geometry={g} castShadow receiveShadow><M c={o.color} t={o.tex} r={o.rep} /></mesh>;
};
// a thin sheet (paper) that curls and flutters: a segmented thin box bent along both axes every frame
const Sheet: React.FC<{o: InkObj; ud: Record<string, unknown>}> = ({o, ud}) => {
  const [w, th, h] = [o.size?.[0] ?? 0.21, o.size?.[1] ?? 0.002, o.size?.[2] ?? 0.29];
  const t = inkClock.t, A = o.bend ?? 0.04, f = o.flutter ?? 2.2;
  const geo = useMemo(() => {
    const g = new THREE.BoxGeometry(w, th, h, 12, 1, 16);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) / w, z = p.getZ(i) / h;
      const y = A * (Math.sin(z * Math.PI * 1.4 + t * f * 6.283) * (z + 0.5) + 0.6 * x * x * Math.sin(t * f * 4.1 + 1.3) + 0.5 * z * z);
      p.setY(i, p.getY(i) + y);
    }
    g.computeVertexNormals();
    return g;
  }, [w, th, h, A, f, t]);
  if (o.unlit) return <mesh userData={{...ud, inkKeepMat: true}} geometry={geo}><meshBasicMaterial color={o.color ?? '#ffffff'} side={THREE.DoubleSide} toneMapped={false} /></mesh>;   // white paper: white on both sides, no shading
  return <mesh userData={ud} geometry={geo} castShadow receiveShadow><M c={o.color ?? '#f6f3ec'} glow={o.glow} t={o.tex} r={o.rep} /></mesh>;
};

const Tube: React.FC<{o: InkObj}> = ({o}) => {
  const curve = useMemo(() => new THREE.CatmullRomCurve3((o.points ?? []).map((q) => new THREE.Vector3(...q)), false, 'catmullrom', 0.1), [o.points]);
  const g = useMemo(() => new THREE.TubeGeometry(curve, 120, o.size?.[0] ?? 0.05, 16, false), [curve, o.size]);
  const pu = o.pulse, t = inkClock.t;
  return (
    <group>
      <mesh userData={{paint: o.paint}} geometry={g} castShadow receiveShadow><M c={o.color ?? '#6a5a50'} t={o.tex} r={o.rep} /></mesh>
      {pu && Array.from({length: pu.n ?? 3}, (_, k) => {   // weak lights travel along it, first point to last
        const u = ((t / (pu.period ?? 2.4)) + k / (pu.n ?? 3)) % 1; const q = curve.getPointAt(u);
        const b = (pu.glow ?? 2) * (0.55 + 0.45 * Math.sin(t * 5.3 + k * 2.1));
        return <mesh key={k} userData={{ink: false, inkKeepMat: true}} position={q}><sphereGeometry args={[pu.size ?? 0.07, 12, 10]} /><meshBasicMaterial color={new THREE.Color(pu.color ?? '#ffb46a').multiplyScalar(b)} toneMapped={false} /></mesh>;
      })}
    </group>
  );
};
// world position of a named anchor (a mesh whose userData.anchor matches)
const findAnchor = (root: THREE.Object3D, name: string) => {
  let hit: THREE.Object3D | null = null;
  root.traverse((x) => { if (!hit && x.userData.anchor === name) hit = x; });
  if (!hit) return null;
  const v = new THREE.Vector3();
  (hit as THREE.Object3D).getWorldPosition(v);
  return v;
};
// rope between two anchors, rebuilt every frame: slack (droops, lies on the floor) while shorter than its length,
// straight when pulled tight; after the snap it shivers and settles
export const inkClock: {t: number; ct: number; f: number; track?: {anchor: string; rel: V3; toff: V3; fov: number}} = {t: 0, ct: 0, f: 0};
const ropeGeo = (o: InkObj, a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.TubeGeometry => {
  const g = ropeGeo0(o, a, b, t);
  const w = o.wind ?? 0;
  if (!w) return g;
  // wind: waves run along the rope (fixed at both ends), sideways and up; the wavelength shortens and the waves whip
  // faster where the rope is slack; a taut rope (len 0) only shivers
  const path = (g.parameters as {path: THREE.Curve<THREE.Vector3>}).path;
  const pts = path.getSpacedPoints(90); const n = pts.length - 1;
  const ax = new THREE.Vector3().subVectors(pts[n], pts[0]); const L = Math.max(0.3, ax.length()); ax.normalize();
  const s1 = new THREE.Vector3().crossVectors(ax, Math.abs(ax.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
  const s2 = new THREE.Vector3().crossVectors(ax, s1).normalize();
  const ct = inkClock.ct;
  const out = pts.map((q, i) => {
    const u = i / n, env = Math.sin(Math.PI * u) * (0.35 + 0.65 * u);   // the free end (a) side moves most
    const k = (2 * Math.PI) / Math.max(0.6, Math.min(2.2, L * 0.45));
    const d = u * L;
    const o1 = Math.sin(k * d - ct * 7.5) * 0.6 + Math.sin(k * 2.3 * d - ct * 13) * 0.25;
    const o2 = Math.cos(k * 0.8 * d - ct * 5.5) * 0.45 + Math.sin(k * 3.1 * d + ct * 9) * 0.15;
    return q.clone().addScaledVector(s1, o1 * w * env).addScaledVector(s2, o2 * w * env);
  });
  g.dispose();
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(out, false, 'centripetal'), 160, o.size?.[0] ?? 0.018, 10, false);
};
const ropeGeo0 = (o: InkObj, a: THREE.Vector3, b: THREE.Vector3, t: number) => {
  if (o.via?.length) {
    // a rope under strain trembles: small fast sideways shivers along its free spans (camera clock, so every frame moves)
    const sh = o.shake ?? 0, ct = inkClock.ct;
    const pts = [a.clone(), ...o.via.map((q) => new THREE.Vector3(...q)), b.clone()];
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1], side = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3(0, 0.3, 1)).normalize();
      out.push(p0);
      if (sh) for (const u of [0.33, 0.66]) out.push(p0.clone().lerp(p1, u).addScaledVector(side, sh * Math.sin(ct * 57 + i * 2.1 + u * 9) * Math.sin(Math.PI * u)));
    }
    out.push(pts[pts.length - 1]);
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(out, false, 'centripetal'), 160, o.size?.[0] ?? 0.018, 10, false);
  }
  if (o.coil && !(o.snapT !== undefined && t >= o.snapT)) {
    // handle -> down to the coil -> spare turns lying on the floor -> up to the other end
    const c = new THREE.Vector3(...o.coil.at), r = o.coil.r ?? 0.11;
    const drop = b.distanceTo(new THREE.Vector3(c.x + r, 0.02, c.z));
    const rise = a.distanceTo(new THREE.Vector3(c.x - r, 0.02, c.z));
    let spare = Math.max(0, (o.len ?? 3) - drop - rise);
    const pts: THREE.Vector3[] = [b.clone()];
    // over the lid edge and down the stove's side (never through its body), then along the floor to the coil
    const h = new THREE.Vector2(c.x + r - b.x, c.z - b.z); const R = o.lid ?? 0.36;
    if (h.length() > R + 0.1) {
      h.normalize();
      pts.push(new THREE.Vector3(b.x + h.x * R * 0.55, b.y - 0.02, b.z + h.y * R * 0.55), new THREE.Vector3(b.x + h.x * R, b.y - 0.06, b.z + h.y * R),
               new THREE.Vector3(b.x + h.x * (R + 0.04), 0.3, b.z + h.y * (R + 0.04)), new THREE.Vector3(b.x + h.x * (R + 0.08), 0.03, b.z + h.y * (R + 0.08)));
    } else { const bm = b.clone().lerp(new THREE.Vector3(c.x + r, 0.02, c.z), 0.6); bm.y = Math.max(0.03, bm.y - 0.12); pts.push(bm); }
    pts.push(new THREE.Vector3(c.x + r, 0.02, c.z));
    // loose, messy loops: each turn its own size and centre, flopped over the last one (not a neat spring)
    const turns = spare / (2 * Math.PI * r);
    const nSeg = Math.max(2, Math.ceil(turns * 22));
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const loops = Array.from({length: Math.ceil(turns) + 1}, () => ({r: r * (0.6 + 0.8 * rnd()), dx: (rnd() - 0.5) * r * 1.1, dz: (rnd() - 0.5) * r * 1.1, sq: 0.7 + 0.5 * rnd()}));
    for (let i = 1; i <= nSeg && spare > 0; i++) {
      const u = i / nSeg, tu = u * turns, li = Math.floor(tu), fr = tu - li, ang = tu * Math.PI * 2;
      const A = loops[li], B = loops[Math.min(loops.length - 1, li + 1)], e = fr * fr * (3 - 2 * fr);
      const rr = A.r + (B.r - A.r) * e, cx = c.x + A.dx + (B.dx - A.dx) * e, cz = c.z + A.dz + (B.dz - A.dz) * e, sq = A.sq + (B.sq - A.sq) * e;
      const yy = 0.02 + 0.03 * Math.max(0, Math.sin(ang * 0.5 + li)) * (li % 2 ? 1 : 0.4);   // loops ride over each other
      pts.push(new THREE.Vector3(cx + Math.cos(ang) * rr, yy, cz + Math.sin(ang) * rr * sq));
    }
    const last = pts[pts.length - 1];
    const am = last.clone().lerp(a, 0.35); am.y = Math.max(am.y, 0.04); pts.push(am);
    pts.push(a.clone());
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 220, o.size?.[0] ?? 0.018, 10, false);
  }
  if (o.to === 'handle' && !o.coil && !o.via && (o.lid ?? 0.36) > 0) {
    const R = o.lid ?? 0.36, h = new THREE.Vector2(a.x - b.x, a.z - b.z), dh = h.length();
    if (dh > R + 0.05 && a.y < b.y + 0.3) {
      h.normalize();
      const e = new THREE.Vector3(b.x + h.x * R, b.y - 0.02, b.z + h.y * R);
      const rest = ropeGeoFree({...o, len: Math.max(0, (o.len ?? 0) - b.distanceTo(e))}, a, e, t);
      const head = new THREE.CatmullRomCurve3([b.clone(), new THREE.Vector3(b.x + h.x * R * 0.6, b.y + 0.05, b.z + h.y * R * 0.6), e.clone()]);
      const restPts = (rest.parameters as {path: THREE.Curve<THREE.Vector3>}).path.getPoints(60);
      const all = [...restPts, ...head.getPoints(8).reverse().slice(1)];
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(all, false, 'centripetal'), 160, o.size?.[0] ?? 0.018, 10, false);
    }
  }
  return ropeGeoFree(o, a, b, t);
};
const ropeGeoFree = (o: InkObj, a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.TubeGeometry => {
  const D = a.distanceTo(b);
  const len = o.len ?? 0;
  let sagD = (o.sag ?? 0) * D * 1.0;
  if (len > D) sagD = Math.sqrt((3 * D * (len - D)) / 8);
  if (o.snapT !== undefined && t >= o.snapT) sagD = Math.min(sagD, 0.02 * D * Math.exp(-(t - o.snapT) * 6)); // pulled tight
  const side = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3(0, 1, 0)).normalize();
  const ts = o.snapT !== undefined ? t - o.snapT : -1;
  const vib = ts >= 0 ? 0.06 * Math.exp(-ts * 7) * Math.sin(ts * Math.PI * 2 * 7) : 0;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = i / 16;
    const q = a.clone().lerp(b, u);
    q.y -= sagD * 4 * u * (1 - u);
    q.addScaledVector(side, vib * Math.sin(Math.PI * u));
    if (q.y < 0.015) q.y = 0.015;
    pts.push(q);
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 100, o.size?.[0] ?? 0.018, 10, false);
};
// a rope never runs through the stove's body: points inside it (in the body's own frame, so a tipped or flying body
// counts too) are pushed out sideways to its surface; the lid and handle on top are left alone (the rope is tied there)
const bodyCache = new WeakMap<THREE.Object3D, {r: number; y0: number; y1: number; cx: number; cz: number}>();
const keepOut = (scene: THREE.Object3D, g: THREE.TubeGeometry, rad: number): THREE.TubeGeometry => {
  const bodies: THREE.Object3D[] = [];
  scene.traverse((x) => { if (x.userData.stoveRoot) { let v = true; for (let y: THREE.Object3D | null = x; y; y = y.parent) v = v && y.visible; if (v) bodies.push(x); } });
  if (!bodies.length) return g;
  const path = (g.parameters as {path: THREE.Curve<THREE.Vector3>}).path;
  const pts = path.getSpacedPoints(Math.max(60, Math.ceil(path.getLength() / 0.03)));
  let moved = false;
  for (const B of bodies) {
    const inv = new THREE.Matrix4().copy(B.matrixWorld).invert();
    let d = bodyCache.get(B);
    if (!d) {
      const bx = new THREE.Box3();
      B.traverse((m) => { const mm = m as THREE.Mesh; if (!mm.isMesh || mm.userData.rope) return; mm.geometry.computeBoundingBox(); bx.union(mm.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mm.matrixWorld))); });
      if (bx.isEmpty()) continue;
      d = {r: 0.5 * Math.min(bx.max.x - bx.min.x, bx.max.z - bx.min.z),   // the body's width (a chimney off to one side does not widen it)
            y0: bx.min.y, y1: bx.max.y, cx: (bx.min.x + bx.max.x) / 2, cz: (bx.min.z + bx.max.z) / 2};
      bodyCache.set(B, d);
    }
    const top = d.y1 - 0.14 * (d.y1 - d.y0);   // the lid and handle
    for (const q of pts) {
      const l = q.clone().applyMatrix4(inv);
      if (l.y < d.y0 - rad || l.y > top) continue;
      const h = new THREE.Vector2(l.x - d.cx, l.z - d.cz), R = d.r + rad + 0.03;
      if (h.length() >= R) continue;
      if (h.lengthSq() < 1e-8) h.set(1, 0);
      h.setLength(R); l.x = d.cx + h.x; l.z = d.cz + h.y;
      q.copy(l.applyMatrix4(B.matrixWorld)); moved = true;
    }
  }
  if (!moved) return g;
  g.dispose();
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), Math.min(400, pts.length * 2), rad, 10, false);
};
const updateRopes = (root: THREE.Object3D | null) => {
  if (!root) return;
  let scene: THREE.Object3D = root; while (scene.parent) scene = scene.parent;
  scene.updateMatrixWorld(true);
  root.traverse((m) => {
    const o = m.userData.attachCfg as InkObj | undefined;
    if (!o || inkClock.t < (o.attachT ?? 0)) return;
    const a = findAnchor(scene, o.attach!);
    if (!a) return;
    const off = o.attachOff ?? [0, 0, 0];
    if (o.attachRot) {
      let ao: THREE.Object3D | null = null; scene.traverse((x) => { if (!ao && x.userData.anchor === o.attach) ao = x; });
      const q = new THREE.Quaternion(); (ao as unknown as THREE.Object3D).getWorldQuaternion(q);
      const v = new THREE.Vector3(...off).applyQuaternion(q);
      m.position.set(a.x + v.x, a.y + v.y, a.z + v.z);
      const r = o.rot ?? [0, 0, 0]; m.quaternion.copy(q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2])));
    } else m.position.set(a.x + off[0], a.y + off[1], a.z + off[2]);
    m.updateMatrixWorld(true);
  });
  root.traverse((m) => {
    const o0 = m.userData.ropeCfg as InkObj | undefined;
    if (!o0 || !o0.from || !o0.to) return;
    const a = findAnchor(scene, o0.from), b = findAnchor(scene, o0.to);
    if (!a || !b) return;
    const o = o0;
    const mesh = m as THREE.Mesh;
    mesh.geometry.dispose();
    mesh.geometry = keepOut(scene, ropeGeo(o, a, b, inkClock.t), o.size?.[0] ?? 0.018);
    mesh.visible = true;
  });
};
const Rope: React.FC<{o: InkObj}> = ({o}) => {
  const g = useMemo(() => (o.from ? new THREE.BufferGeometry() : new THREE.TubeGeometry(new THREE.CatmullRomCurve3((o.points ?? []).map((q) => new THREE.Vector3(...q))), 100, o.size?.[0] ?? 0.018, 10, false)), [o]);
  // the shadow is cast from a fatter copy of the rope (vertices pushed out along the normal, in the shadow pass only):
  // a thin rope's own shadow breaks into stripes (it is thinner than the shadow bias); this gives one clean line
  const depthMat = useMemo(() => {
    const m = new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking});
    m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * 0.026;'); };
    return m;
  }, []);
  return <mesh userData={{ink: true, rope: true, ropeCfg: o.from ? o : undefined}} visible={!o.from} geometry={g} castShadow customDepthMaterial={depthMat}><M c={o.color ?? '#c9a26b'} t={o.tex ?? 'cloth'} r={[8, 1]} /></mesh>;
};

// wall with a sliced-open window: the cut faces are hatched (classic cutaway drawing)
const CutWall: React.FC<{o: InkObj}> = ({o}) => {
  const [W, H, T, hw, hh] = [o.size?.[0] ?? 6, o.size?.[1] ?? 4, o.size?.[2] ?? 0.4, o.size?.[3] ?? 3, o.size?.[4] ?? 2.2];
  const hatch = useMemo(() => canvasTex(256, 256, (g) => {
    g.fillStyle = o.inner ?? '#e8d9b8'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(40,28,50,0.55)'; g.lineWidth = 6;
    for (let i = -256; i < 512; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke(); }
  }), [o.inner]);
  const c = o.color ?? '#b9a4d8';
  const side = (W - hw) / 2, top = (H - hh) / 2;
  return (
    <group>
      <mesh userData={{paint: true}} position={[-(hw / 2 + side / 2), 0, 0]}><boxGeometry args={[side, H, T]} /><M c={c} /></mesh>
      <mesh userData={{paint: true}} position={[hw / 2 + side / 2, 0, 0]}><boxGeometry args={[side, H, T]} /><M c={c} /></mesh>
      <mesh userData={{paint: true}} position={[0, hh / 2 + top / 2, 0]}><boxGeometry args={[hw, top, T]} /><M c={c} /></mesh>
      <mesh userData={{paint: true}} position={[0, -(hh / 2 + top / 2), 0]}><boxGeometry args={[hw, top, T]} /><M c={c} /></mesh>
      {/* hatched cut faces around the opening */}
      {([[[-hw / 2, 0, 0], [0, Math.PI / 2, 0], [T, hh]], [[hw / 2, 0, 0], [0, -Math.PI / 2, 0], [T, hh]], [[0, hh / 2, 0], [Math.PI / 2, 0, 0], [hw, T]], [[0, -hh / 2, 0], [-Math.PI / 2, 0, 0], [hw, T]]] as [V3, V3, [number, number]][]).map(([p, r, s], i) => (
        <mesh key={i} userData={{ink: false, inkKeepMat: false}} position={p} rotation={r}><planeGeometry args={s} /><meshStandardMaterial map={hatch} side={THREE.DoubleSide} /></mesh>
      ))}
    </group>
  );
};

// an original companion: a round cast-iron weight with a carry handle on top (the rope ties there), a riveted band,
// one porthole with a warm flame inside, big eyes with heavy brows (no mouth: the eyes carry the feeling), stubby legs
const flameTex = (glow: string) =>
  canvasTex(256, 256, (g) => {
    const c = new THREE.Color(glow);
    const gr = g.createRadialGradient(128, 150, 10, 128, 140, 128);
    gr.addColorStop(0, '#fff3c8'); gr.addColorStop(0.45, `#${c.getHexString()}`); gr.addColorStop(1, '#5a1e08');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#fff6d8';
    g.beginPath(); g.moveTo(128, 50); g.bezierCurveTo(175, 110, 180, 170, 128, 205); g.bezierCurveTo(76, 170, 84, 115, 128, 50); g.fill();
    g.fillStyle = '#ffd27a';
    g.beginPath(); g.moveTo(128, 110); g.bezierCurveTo(150, 140, 152, 172, 128, 190); g.bezierCurveTo(104, 172, 108, 142, 128, 110); g.fill();
  });
const CompanionModel: React.FC<{c: Companion}> = ({c}) => {
  const d = c.design, f = c.face;
  const R = 0.42;
  const look = f.look ?? [0, 0];
  const pr = (f.pupil ?? 0.5) * 0.05;
  const brow = f.brow; // radians: + = worried (inner ends up), - = determined (inner ends down)
  const ft = useMemo(() => flameTex(d.glow), [d.glow]);
  return (
    <group position={c.at} rotation={c.rot} scale={c.s ?? 1}>
      <group rotation={[0, 0, c.lean ?? 0]}>
        <mesh position={[0, R + 0.1, 0]} scale={[1, 0.94, 1]} castShadow><sphereGeometry args={[R, 48, 32]} /><meshStandardMaterial color={d.body} /></mesh>
        {/* carry handle on top: the rope is tied here */}
        <mesh position={[0, R * 1.82 + 0.1, 0]} castShadow><torusGeometry args={[0.2, 0.055, 16, 40, Math.PI]} /><meshStandardMaterial color={d.body} /></mesh>
        {[-1, 1].map((s) => <mesh key={s} position={[s * 0.2, R * 1.78 + 0.08, 0]}><cylinderGeometry args={[0.07, 0.085, 0.07, 18]} /><meshStandardMaterial color={d.band} /></mesh>)}
        {/* riveted band round the middle */}
        <mesh position={[0, R + 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[R * 0.99, 0.035, 12, 64]} /><meshStandardMaterial color={d.band} /></mesh>
        {Array.from({length: 10}, (_, i) => {
          const a = (i / 10) * Math.PI * 2;
          return <mesh key={i} position={[Math.sin(a) * R * 1.02, R + 0.02, Math.cos(a) * R * 1.02]}><sphereGeometry args={[0.022, 10, 8]} /><meshStandardMaterial color={d.band} /></mesh>;
        })}
        {/* the one warm glow: a riveted porthole low on the belly with a little flame inside */}
        <group position={[0, R + 0.1 - R * 0.94 * 0.42, R * 0.93]} rotation={[0.45, 0, 0]}>
          <mesh><torusGeometry args={[0.1, 0.028, 12, 32]} /><meshStandardMaterial color={d.band} /></mesh>
          <mesh userData={{ink: false, inkKeepMat: true}} position={[0, 0, -0.004]}><circleGeometry args={[0.092, 32]} /><meshBasicMaterial map={ft} toneMapped={false} color={new THREE.Color(1.6, 1.6, 1.6)} /></mesh>
          {Array.from({length: 6}, (_, i) => <mesh key={i} position={[Math.cos((i / 6) * Math.PI * 2) * 0.1, Math.sin((i / 6) * Math.PI * 2) * 0.1, 0.02]}><sphereGeometry args={[0.012, 8, 6]} /><meshStandardMaterial color={d.band} /></mesh>)}
        </group>
        {(d.glowLight ?? 1) > 0 && <pointLight position={[0, R - 0.1, R + 0.45]} color={d.glow} intensity={0.5 * (d.glowLight ?? 1)} distance={1.0} />}
        {/* eyes: big white ovals, dark pupils, heavy brows (the brows carry the feeling) */}
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.15, R + 0.24, R * 0.82]} rotation={[-0.2, s * 0.28, 0]}>
            <mesh scale={[1, 1.25, 0.5]}><sphereGeometry args={[0.095, 28, 20]} /><meshStandardMaterial color={d.eye} /></mesh>
            <mesh userData={{ink: false}} position={[look[0] * 0.032, look[1] * 0.045 - 0.01, 0.046]} scale={[1, 1.15, 0.4]}><sphereGeometry args={[0.034 + pr * 0.5, 20, 14]} /><meshStandardMaterial color={d.pupil} /></mesh>
            <mesh userData={{ink: false}} position={[look[0] * 0.032 + 0.014, look[1] * 0.045 + 0.014, 0.062]}><sphereGeometry args={[0.01, 10, 8]} /><meshBasicMaterial color="#ffffff" /></mesh>
            <mesh position={[0, 0.145 + (f.browY ?? 0), 0.02]} rotation={[0, 0, -s * brow]}><boxGeometry args={[0.19, 0.04, 0.045]} /><meshStandardMaterial color={d.band} /></mesh>
          </group>
        ))}
      </group>
      {/* stubby legs + round feet */}
      {[-1, 1].map((s, i) => (
        <group key={s} position={[s * 0.19, 0, (c.feet?.[i] ?? 0)]}>
          <mesh position={[0, 0.1, 0]} castShadow><cylinderGeometry args={[0.075, 0.085, 0.18, 18]} /><meshStandardMaterial color={d.body} /></mesh>
          <mesh position={[0, 0.035, 0.045]} scale={[1, 0.55, 1.35]} castShadow><sphereGeometry args={[0.11, 24, 16]} /><meshStandardMaterial color={d.foot} /></mesh>
        </group>
      ))}
    </group>
  );
};

// ---------------------------------------------------------------- painted sky backdrop
const Backdrop: React.FC<{sky: InkProps['sky']; r?: number}> = ({sky, r}) => {
  const t = useMemo(() => canvasTex(2048, 1024, (g, rnd) => {
    const gr = g.createLinearGradient(0, 0, 0, 1024);
    gr.addColorStop(0, sky.top); gr.addColorStop(1, sky.bottom);
    g.fillStyle = gr; g.fillRect(0, 0, 2048, 1024);
    for (let i = 0; i < (sky.plain ? 0 : sky.clouds ? 40 : 180); i++) {   // plain: a clean gradient, no painted strokes
      const x = rnd() * 2048, y = (sky.clouds ? 380 : 0) + rnd() * (sky.clouds ? 320 : 700), l = 120 + rnd() * 380;
      g.strokeStyle = sky.strokes[i % sky.strokes.length] + '44';
      g.lineWidth = 20 + rnd() * 60; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + l * 0.3, y - 20, x + l * 0.7, y + 20, x + l, y); g.stroke();
    }
    // painted clouds: clusters of soft round puffs, lit from below by the low sun
    for (let c = 0; c < (sky.clouds ?? 0); c++) {
      const cx = rnd() * 2048, cy = 50 + rnd() * 260, w = 70 + rnd() * 110;
      for (let k = 0; k < 9; k++) {
        const px = cx + (rnd() - 0.5) * w, py = cy + (rnd() - 0.5) * w * 0.22, r = w * (0.1 + rnd() * 0.12);
        const gr = g.createRadialGradient(px, py - r * 0.3, r * 0.1, px, py, r);
        gr.addColorStop(0, '#ffffffee'); gr.addColorStop(0.7, (sky.strokes[1] ?? '#ffe2c0') + 'cc'); gr.addColorStop(1, '#ffffff00');
        g.fillStyle = gr; g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
      }
    }
  }, 5), [sky]);
  return <mesh userData={{inkSkip: true}} scale={[-1, 1, 1]}><sphereGeometry args={[r ?? 150, 48, 24]} /><meshBasicMaterial map={t} side={THREE.BackSide} toneMapped={false} /></mesh>;
};

const Cam: React.FC<{c: InkProps['cam']; keys?: InkProps['camKeys']; t: number; view?: InkProps['view']; frame: number; w: number; h: number}> = ({c: c0, keys, t, view, frame, w, h}) => {
  const c = keys?.length ? {pos: crV(keys, (k) => k.pos, t), target: crV(keys, (k) => k.target, t), fov: (() => { const [a, b, u] = seg(keys, t); return lerpN(a.fov, b.fov, sm(u)); })(), up: (keys[0] as {up?: V3}).up} : c0;
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const tk = keys?.length ? seg(keys, t)[0].track : undefined;
  inkClock.track = tk ? {anchor: tk, rel: c.pos, toff: c.target, fov: c.fov} : undefined;
  camera.position.set(...c.pos); camera.fov = c.fov; camera.near = 0.08; camera.far = 1200;   // (a tighter near/far: flat ground far away stays clean)
  camera.up.set(...((c as {up?: V3}).up ?? [0, 1, 0]));   // optional: the camera's up (level with tilted ground)
  camera.lookAt(new THREE.Vector3(...c.target));
  if (view) {
    let k = view.keys[0];
    for (const v of view.keys) if (v.f <= frame) k = v;
    camera.aspect = view.full[0] / view.full[1];
    camera.setViewOffset(view.full[0], view.full[1], k.off[0], k.off[1], w, h);
  }
  camera.updateProjectionMatrix();
  return null;
};

// ---------------------------------------------------------------- contact check
// Characters, ropes and moving props must never go inside each other. Points sampled on the surface of one body
// (pushed 1.5 cm inwards, so touching is fine) are tested against the other body's meshes with rays in two
// directions (inside = odd number of crossings both ways). Results go to the console, one line per frame.
const CONTACT_TOL = 0.015;
const rayDirs = [new THREE.Vector3(1, 0.013, 0.007).normalize(), new THREE.Vector3(-0.011, -1, 0.009).normalize()];
const meshesOf = (g: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  g.traverseVisible((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.isOutline && !m.userData.inkSkip && !(m.material as THREE.Material & {transparent?: boolean; opacity?: number}).transparent) out.push(m); });
  return out;
};
const boxOf = (ms: THREE.Mesh[]) => { const b = new THREE.Box3(); for (const m of ms) b.expandByObject(m); return b; };
const samplePts = (ms: THREE.Mesh[], per = 48) => {
  const pts: THREE.Vector3[] = []; const v = new THREE.Vector3(), n = new THREE.Vector3(); const nm = new THREE.Matrix3();
  for (const m of ms) {
    const pos = m.geometry.getAttribute('position'); const nor = m.geometry.getAttribute('normal');
    if (!pos) continue;
    nm.getNormalMatrix(m.matrixWorld);
    const step = Math.max(1, Math.floor(pos.count / per));
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (nor) { n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); v.addScaledVector(n, -CONTACT_TOL); }
      pts.push(v.clone());
    }
  }
  return pts;
};
const rc = new THREE.Raycaster();
const insideCount = (pts: THREE.Vector3[], targets: THREE.Mesh[]) => {
  if (!pts.length || !targets.length) return 0;
  const tb = boxOf(targets);
  const near = pts.filter((q) => tb.containsPoint(q));
  if (!near.length) return 0;
  const sides = targets.map((m) => { const mt = m.material as THREE.Material; const s0 = mt.side; mt.side = THREE.DoubleSide; return [mt, s0] as const; });
  let n = 0;
  for (const q of near) {
    let inside = true;
    for (const d of rayDirs) {
      rc.set(q, d); rc.far = 50;
      if (rc.intersectObjects(targets, false).length % 2 === 0) { inside = false; break; }
    }
    if (inside) n++;
  }
  for (const [mt, s0] of sides) mt.side = s0;
  return n;
};
const contactProbe = (root: THREE.Object3D) => {
  root.updateMatrixWorld(true);
  const groups: {name: string; moving: boolean; attached?: string; ms: THREE.Mesh[]; box: THREE.Box3; touch?: [number, number][]}[] = [];
  root.traverse((o) => {
    if (!o.userData.contact || !o.visible) return;
    const ms = meshesOf(o).filter((m) => !m.userData.rope);
    if (!ms.length) return;
    const box = boxOf(ms), sz = box.getSize(new THREE.Vector3());
    // thin still things (floor plates, signs) are surfaces to stand or lean on, not bodies
    if (!o.userData.contactMoving && Math.min(sz.x, sz.y, sz.z) < 0.03) return;
    groups.push({name: o.userData.contact, moving: !!o.userData.contactMoving, attached: o.userData.contactAttached, ms, box, touch: o.userData.touchCfg});
  });
  const chars = groups.filter((g) => g.name === 'host' || g.name.startsWith('stove') || g.name.startsWith('rig:'));
  const hits: [string, string, number][] = [];
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const A = groups[i], B = groups[j];
      if (!A.moving && !B.moving) continue;
      const isChar = (g: typeof A) => g.name === 'host' || g.name.startsWith('stove') || g.name.startsWith('rig:');
      if (!isChar(A) && !isChar(B) && !(A.moving && B.moving)) continue;   // props only matter against characters or each other while moving
      if (A.attached || B.attached) { const att = A.attached ? A : B, other = A.attached ? B : A; if (isChar(other)) continue; }   // held / tied-on things touch their owner
      const touching = (g: typeof A) => { const w = g.touch; return !!w && w.some(([a0, b0]) => inkClock.t >= a0 && inkClock.t < b0); };
      if ((touching(A) && B.name === 'host') || (touching(B) && A.name === 'host')) continue;   // in his hands right now: the touch check covers it
      if (!A.box.intersectsBox(B.box)) continue;
      const n = insideCount(samplePts(A.ms), B.ms) + insideCount(samplePts(B.ms), A.ms);
      if (n >= 2) hits.push([A.name, B.name, n]);
    }
  }
  // ropes: the line of the rope (away from its two tied ends) must not run inside a character or a prop
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData.rope || !m.visible) return;
    const path = (m.geometry as THREE.TubeGeometry).parameters?.path;
    if (!path) return;
    const pts = path.getSpacedPoints(Math.max(60, Math.ceil(path.getLength() / 0.04)));   // dense: a long rope may not pass through a body between two samples
    const a = pts[0], b = pts[pts.length - 1];
    // a hand may hold the rope anywhere along it (fingers round it): points inside a fist are a grip, not a pass-through
    const hands: THREE.Vector3[] = [];
    root.traverse((h) => { if (h.userData.anchor === 'handL' || h.userData.anchor === 'handR') hands.push(new THREE.Vector3().setFromMatrixPosition(h.matrixWorld)); });
    const mid = pts.filter((q) => q.distanceTo(a) > 0.16 && q.distanceTo(b) > 0.16 && !hands.some((h) => h.distanceTo(q) < 0.11));
    for (const g of [...chars, ...groups.filter((x) => !chars.includes(x) && !x.attached)]) {
      const n = insideCount(mid, g.ms);
      if (n >= 2) hits.push(['rope', g.name, n]);
    }
  });
  // nothing below the floor
  // (measured on the surface points themselves: a box around a tipped or lying body reaches far below the real body)
  let ball: number[] | undefined; root.traverse((o) => { if (o.userData.floorBall) ball = o.userData.floorBall; });
  for (const g of [...chars, ...groups.filter((x) => x.name.startsWith('rig:'))]) {
    if (ball) {   // the ground is a ball: nothing may go inside it
      const c = new THREE.Vector3(ball[0], ball[1], ball[2]); let low = Infinity;
      for (const q of samplePts(g.ms, 400)) low = Math.min(low, q.distanceTo(c) - ball[3]);
      if (low < -0.04) hits.push([g.name, 'floor', Math.round(-low * 100)]);
      continue;
    }
    if (g.box.min.y >= -0.04) continue;
    let low = Infinity; for (const q of samplePts(g.ms, 400)) low = Math.min(low, q.y);
    if (low < -0.04) hits.push([g.name, 'floor', Math.round(-low * 100)]);
  }
  // things a character is using must be in a hand; things meant to rest on the ground must not hover
  {
    const hands: THREE.Vector3[] = [];
    root.traverse((h) => { if (h.userData.anchor === 'handL' || h.userData.anchor === 'handR') hands.push(new THREE.Vector3().setFromMatrixPosition(h.matrixWorld)); });
    const inWin = (w?: [number, number][]) => !!w && w.some(([a, b]) => inkClock.t >= a && inkClock.t < b);
    root.traverse((o) => {
      const tw = o.userData.touchCfg as [number, number][] | undefined, rw = o.userData.restCfg as [number, number][] | undefined;
      if ((!inWin(tw) && !inWin(rw)) || !o.visible) return;
      const ms = meshesOf(o); if (!ms.length) return;
      const pts = samplePts(ms, 200); const nm = (o.userData.contact as string) ?? 'prop';
      if (inWin(tw) && hands.length) {
        // nearest point on the surface itself (corner points alone would miss a hand in the middle of a long board)
        let d = Infinity; const tri = new THREE.Triangle(), cp = new THREE.Vector3(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
        for (const m of ms) {
          const g = m.geometry as THREE.BufferGeometry; const pos = g.attributes.position as THREE.BufferAttribute; const idx = g.index;
          const n = idx ? idx.count : pos.count;
          for (let i = 0; i + 2 < n; i += 3) {
            const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
            va.fromBufferAttribute(pos, ia).applyMatrix4(m.matrixWorld); vb.fromBufferAttribute(pos, ib).applyMatrix4(m.matrixWorld); vc.fromBufferAttribute(pos, ic).applyMatrix4(m.matrixWorld);
            tri.set(va, vb, vc); for (const h of hands) { tri.closestPointToPoint(h, cp); d = Math.min(d, cp.distanceTo(h)); }
          }
        }
        if (d > 0.1) hits.push([nm, 'hand-gap', Math.round(d * 100)]);
      }
      if (inWin(rw) && ball) {
        const c = new THREE.Vector3(ball[0], ball[1], ball[2]); let low = Infinity;
        for (const q of pts) low = Math.min(low, q.distanceTo(c) - ball[3]);
        if (low > 0.06) hits.push([nm, 'hovers', Math.round(low * 100)]);
      }
    });
  }
  const anchors: Record<string, number[]> = {};
  root.traverse((o) => { if (o.userData.anchor) { const v = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); anchors[o.userData.anchor] = [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]; } });
  const boxes: Record<string, number[]> = {};
  for (const g of chars) boxes[g.name] = [...g.box.min.toArray(), ...g.box.max.toArray()].map((v) => +v.toFixed(3));
  console.log('CONTACT ' + JSON.stringify({f: inkClock.f, hits, anchors, boxes}));
};

// a body never sinks into the floor: if any part of a character (or the stove, when he tips) dips below y = 0 (a boot toe on a back-swung leg,
// a head on a body lying down), the whole character is lifted just enough to rest on the floor
const floorClamp = (root: THREE.Object3D | null) => {
  if (!root) return;
  root.traverse((g) => {
    if (!g.userData.floorClamp) return;
    const ball = g.userData.floorBall as [number, number, number, number] | undefined;
    if (ball) {   // curved ground: nothing of the body may sink inside the ball (lifted along the ground normal)
      g.position.set(0, 0, 0); g.updateMatrixWorld(true);
      const c = new THREE.Vector3(ball[0], ball[1], ball[2]); let dmin = Infinity; const v = new THREE.Vector3(), at = new THREE.Vector3();
      for (const m of meshesOf(g)) {
        if (m.userData.rope) continue;
        const pos = m.geometry.getAttribute('position'); if (!pos) continue;
        const step = Math.max(1, Math.floor(pos.count / 300));
        for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); const d = v.distanceTo(c) - ball[3]; if (d < dmin) { dmin = d; at.copy(v); } }
      }
      if (dmin < 0 && dmin > -1) { g.position.copy(at.sub(c).normalize().multiplyScalar(-dmin)); g.updateMatrixWorld(true); }
      return;
    }
    g.position.y = 0; g.updateMatrixWorld(true);
    let low = Infinity; const v = new THREE.Vector3();
    for (const m of meshesOf(g)) {
      if (m.userData.rope) continue;
      const pos = m.geometry.getAttribute('position'); if (!pos) continue;
      const step = Math.max(1, Math.floor(pos.count / 300));
      for (let i = 0; i < pos.count; i += step) low = Math.min(low, v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).y);
    }
    if (low < 0 && low > -1) { g.position.y = -low; g.updateMatrixWorld(true); }
  });
};

// a camera that follows an anchor (a hand, the belt): placed after the body is posed, so it is exact on every frame
const trackCam = (root: THREE.Object3D | null, camera: THREE.PerspectiveCamera) => {
  const tr = inkClock.track;
  if (!root || !tr) return;
  let sc: THREE.Object3D = root; while (sc.parent) sc = sc.parent;
  const A = findAnchor(sc, tr.anchor); if (!A) return;
  camera.position.set(A.x + tr.rel[0], A.y + tr.rel[1], A.z + tr.rel[2]);
  camera.lookAt(A.x + tr.toff[0], A.y + tr.toff[1], A.z + tr.toff[2]);
  camera.fov = tr.fov; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
};

const Inked: React.FC<{p: InkProps; children: React.ReactNode}> = ({p, children}) => {
  const ref = useRef<THREE.Group>(null);
  const advance = useThree((s) => s.advance);
  const [h] = useState(() => delayRender('ink conversion', {timeoutInMilliseconds: 60000}));
  const convert = () => { if (ref.current) { if (p.pass && p.pass !== 'beauty') auxify(ref.current, p); else inkify(ref.current, p); } };
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  useFrame(() => { floorClamp(ref.current); updateRopes(ref.current); trackCam(ref.current, camera); convert(); if (p.contactCheck && ref.current) contactProbe(ref.current); });
  useEffect(() => {
    // the host model builds its parts over a few frames: convert once everything is mounted
    let n = 0;
    const tick = () => {
      if (n++ < 8) return requestAnimationFrame(tick);
      floorClamp(ref.current); updateRopes(ref.current); trackCam(ref.current, camera); convert();
      advance(performance.now());
      continueRender(h);
    };
    requestAnimationFrame(tick);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <group ref={ref}>{children}</group>;
};

export const InkScene: React.FC<InkProps> = (p) => {
  const f0 = useCurrentFrame();
  const frame = p.frameMap?.length ? p.frameMap[Math.min(f0, p.frameMap.length - 1)] : f0;
  const ct = frame / (p.fps ?? 30);
  // characters move on their own clock (e.g. 12 drawings a second), the camera on every frame
  const vt = p.charFps ? Math.floor(ct * p.charFps + 1e-6) / p.charFps : ct;
  inkClock.t = vt; inkClock.ct = ct; inkClock.f = frame;
  inkOpts.brush3d = !!p.brush3d;
  let host = p.host;
  let pitch = 0, lift = 0, roll = 0;
  if (host && p.hostPath?.length) {
    const at = crV(p.hostPath, (k) => k.at, vt);
    const hy = p.hostPath.filter((k) => k.yaw !== undefined);
    const yaw = hy.length ? (() => { const [a, b, u] = seg(hy, vt); return lerpN(a.yaw!, b.yaw!, sm(u)); })() : host.yaw;
    host = {...host, at, yaw};
    const hp = p.hostPath.filter((k) => k.pitch !== undefined);
    if (hp.length) { const [a, b, u] = seg(hp, vt); pitch = lerpN(a.pitch!, b.pitch!, b.lin ? u : sm(u)); }   // lin: steady spin (tumbling)
    const hr = p.hostPath.filter((k) => k.roll !== undefined);
    if (hr.length) { const [a, b, u] = seg(hr, vt); roll = lerpN(a.roll!, b.roll!, sm(u)); }   // a sideways lean about the facing axis (lying on one side)
    const hl = p.hostPath.filter((k) => k.lift !== undefined);
    if (hl.length) { const [a, b, u] = seg(hl, vt); lift = lerpN(a.lift!, b.lift!, sm(u)); }
  }
  // a whole-body tip about the body's left-right axis at the feet (falls flat on the back, tumbles forward)
  const tipQ = new THREE.Quaternion();
  if (host && pitch) { const yr = THREE.MathUtils.degToRad(host.yaw ?? 0); tipQ.setFromAxisAngle(new THREE.Vector3(Math.cos(yr), 0, -Math.sin(yr)), THREE.MathUtils.degToRad(pitch)); }
  if (host && roll) { const yr = THREE.MathUtils.degToRad(host.yaw ?? 0); tipQ.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(yr), 0, Math.cos(yr)), THREE.MathUtils.degToRad(roll))); }
  const stoves = p.stove ? (Array.isArray(p.stove) ? p.stove : [p.stove]).map((st) => (p.stoveKeys?.length ? stoveAt(st, p.stoveKeys, vt) : st)) : [];
  const world = {camAt: () => ({pos: new THREE.Vector3(...p.cam.pos), target: new THREE.Vector3(...p.cam.target), fov: p.cam.fov})};
  const aux = !!p.pass && p.pass !== 'beauty';
  return (
    <AbsoluteFill style={{background: aux ? '#000' : p.sky.bottom}}>
      <ThreeCanvas width={p.w} height={p.h} shadows={aux ? false : {type: THREE.PCFSoftShadowMap}} gl={{antialias: !aux, toneMapping: aux ? THREE.NoToneMapping : THREE.NeutralToneMapping, toneMappingExposure: p.exposure ?? 1}}>
        <Cam c={p.cam} keys={p.camKeys} t={ct} view={p.view} frame={frame} w={p.w} h={p.h} />
        {p.fog && <fog attach="fog" args={[p.fog.color, p.fog.near, p.fog.far]} />}
        <hemisphereLight args={[p.ambient.sky, p.ambient.ground, p.ambient.i * keyLin(p.ambientKeys?.map((k) => ({t: k.t, i: k.k})), ct, 1)]} />
        {p.lights.map((l0, i) => ({...l0, i: keyLin(l0.iKeys, ct, l0.i)})).map((l, i) =>
          l.kind === 'dir' ? <directionalLight key={i} position={l.pos} color={l.color} intensity={l.i} castShadow={l.shadow} shadow-bias={-0.0006} shadow-normalBias={0.05} shadow-mapSize-width={4096} shadow-mapSize-height={4096} shadow-camera-left={-(p.shadowSpan ?? 17)} shadow-camera-right={p.shadowSpan ?? 17} shadow-camera-top={p.shadowSpan ?? 17} shadow-camera-bottom={-(p.shadowSpan ?? 17)} shadow-camera-far={p.shadowSpan ? p.shadowSpan * 4 + 20 : 80} />
          : l.kind === 'point' ? <pointLight key={i} position={l.pos} color={l.color} intensity={l.i} distance={l.dist ?? 0} />
          : <SpotL key={i} l={l} />,
        )}
        {!aux && <Backdrop sky={p.sky} r={p.skyR} />}
        <Inked p={p}>
          {p.objects.map((o, i) => [o, i] as const).filter(([o]) => !o.rig && (!p.hideMoving || !(o.kind === 'rope' || o.kind === 'motes' || o.keys?.length || o.attach || o.dialKeys || o.vis)) && (!o.vis || (vt >= o.vis[0] && vt < o.vis[1]))).map(([o, i]) => <Obj key={i} o={o} idx={i} />)}
          {!p.hideMoving && (p.rigs ?? []).filter((r) => !r.vis || (vt >= r.vis[0] && vt < r.vis[1])).map((r) => <RigGroup key={r.id} r={r}>{p.objects.map((o, i) => [o, i] as const).filter(([o]) => o.rig === r.id && (!o.vis || (vt >= o.vis[0] && vt < o.vis[1]))).map(([o, i]) => <Obj key={i} o={o} idx={i} inRig />)}</RigGroup>)}
          {p.companion && <CompanionModel c={p.companion} />}
          {!p.hideMoving && <group userData={{charRoot: true}}>
            {stoves.map((st, i) => <group key={i} userData={{floorClamp: true}}><group userData={{contact: `stove${i}`, contactMoving: true}}><StoveModel c={st} /></group></group>)}
            {host && <group userData={{floorClamp: p.floor !== false || !!p.groundBall, floorBall: p.groundBall}}><group userData={{contact: 'host', contactMoving: true, colorLock: true}} position={[host.at[0], host.at[1] + lift, host.at[2]]} quaternion={tipQ}><group position={[-host.at[0], -host.at[1], -host.at[2]]}><HostPilot cfg={host} vt={vt} world={world} hidden={!!(host as {hide?: [number, number][]}).hide?.some(([a, b]) => vt >= a && vt < b)} /></group></group></group>}
          </group>}
        </Inked>
        {!aux && p.fx !== false && <Fx replay={false} bloom={p.bloom ?? 0.45} threshold={1.0} vignette={p.bloom === 0 ? 0 : 0.28} replayVignette={0.3} hdr />}
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

// linear in time between keys; before the first / after the last key it holds
function keyLin(ks: {t: number; i: number}[] | undefined, t: number, dflt: number) {
  if (!ks?.length) return dflt;
  if (t <= ks[0].t) return ks[0].i;
  for (let j = 1; j < ks.length; j++) if (t <= ks[j].t) { const a = ks[j - 1], b = ks[j]; return a.i + (b.i - a.i) * (t - a.t) / Math.max(1e-6, b.t - a.t); }
  return ks[ks.length - 1].i;
}

const SpotL: React.FC<{l: InkProps['lights'][number]}> = ({l}) => {
  const ref = useRef<THREE.SpotLight>(null);
  const tgt = useMemo(() => new THREE.Object3D(), []);
  tgt.position.set(...(l.target ?? [0, 0, 0]));
  useEffect(() => { if (ref.current) { ref.current.target = tgt; tgt.updateMatrixWorld(); } }, [tgt]);
  return (
    <>
      <primitive object={tgt} />
      <spotLight ref={ref} position={l.pos} color={l.color} intensity={l.i} angle={l.angle ?? 0.5} penumbra={l.penumbra ?? 0.4} distance={l.dist ?? 0} decay={1.2} castShadow={l.shadow} shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
    </>
  );
};

export const calculateInkMetadata: CalculateMetadataFunction<InkProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: Math.max(1, Math.round((props.seconds ?? 1) * (props.fps ?? 30))), fps: props.fps ?? 30});
