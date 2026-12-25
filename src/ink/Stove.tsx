// A small stove-shaped character for the ink look. Every shape choice (body, chimney, door, legs, handle, eyes),
// colour and expression comes in as props; this file only knows how to build those parts.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

type V3 = [number, number, number];
export type StoveDesign = {
  body: {shape: 'belly' | 'box' | 'octa'; w: number; h: number; d: number; r?: number};
  iron: string; dark: string; wear: string; rust: string; fire: string; eye: string; pupil: string;
  chimney: {x?: number; z?: number; r: number; h: number; tilt?: number; cap?: 'hat' | 'ring' | 'none'; side?: {angle: number; yf: number; out: number}};
  door: {shape: 'round' | 'arch' | 'square'; w: number; h: number; y: number; bars?: number};
  legs: {kind: 'claw' | 'block' | 'peg'; n: 2 | 4; h: number};
  handle: {kind: 'bail' | 'loop'; s?: number; z?: number};
  eyes: {y: number; spread: number; size: number};
  extras?: {rivets?: boolean; top?: boolean; band?: number; vent?: boolean};
  seed?: number;
};
export type StoveFace = {lid?: number; low?: number; brow?: number; browY?: number; look?: [number, number]; pupil?: number; fire?: number; fireRound?: boolean; fireMood?: 'steady' | 'flicker' | 'tall' | 'blaze'; browW?: number; lean?: number; tilt?: number; squash?: number};
export type StoveChar = {at: V3; rot?: V3; s?: number; design: StoveDesign; face: StoveFace; fireLight?: number};

const tex = (w: number, h: number, seed: number, draw: (g: CanvasRenderingContext2D, rnd: () => number) => void) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  draw(c.getContext('2d')!, rnd);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

// cast iron: warm base, soft mottling, scuffed lighter edges, soot near the top, rust specks near the bottom
const ironTex = (d: StoveDesign, edges: boolean) =>
  tex(512, 512, d.seed ?? 3, (g, rnd) => {
    g.fillStyle = d.iron; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 8 + rnd() * 22;
      g.fillStyle = rnd() < 0.55 ? 'rgba(0,0,0,0.06)' : 'rgba(255,230,200,0.035)';
      g.beginPath(); g.ellipse(x, y, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2); g.fill();
    }
    const soot = g.createLinearGradient(0, 0, 0, 160);
    soot.addColorStop(0, 'rgba(10,6,4,0.45)'); soot.addColorStop(1, 'rgba(10,6,4,0)');
    g.fillStyle = soot; g.fillRect(0, 0, 512, 160);
    for (let i = 0; i < 30; i++) {
      const x = rnd() * 512, y = 400 + rnd() * 112, r = 5 + rnd() * 10;
      g.fillStyle = d.rust; g.globalAlpha = 0.2 + rnd() * 0.3;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
    if (edges) {
      // worn edges: the paint is rubbed off where hands and boots touch, so bare metal shows as broken lighter strokes
      g.strokeStyle = d.wear; g.lineCap = 'round';
      for (const side of [0, 1, 2, 3]) {
        for (let i = 0; i < 14; i++) {
          const a = rnd() * 512, l = 10 + rnd() * 55, o = 2 + rnd() * 8;
          g.lineWidth = 1.5 + rnd() * 4; g.globalAlpha = 0.18 + rnd() * 0.32;
          g.beginPath();
          if (side === 0) { g.moveTo(a, o); g.lineTo(a + l, o + rnd() * 4); }
          if (side === 1) { g.moveTo(a, 512 - o); g.lineTo(a + l, 512 - o - rnd() * 4); }
          if (side === 2) { g.moveTo(o, a); g.lineTo(o + rnd() * 4, a + l); }
          if (side === 3) { g.moveTo(512 - o, a); g.lineTo(512 - o - rnd() * 4, a + l); }
          g.stroke();
        }
      }
      g.globalAlpha = 1;
    }
  });

// the fire behind the door: dark chamber, glowing coals, flames (or a round ball of flame with no gravity)
const fireTex = (col: string, amount: number, round: boolean, seed: number, mood: 'steady' | 'flicker' | 'tall' | 'blaze' = 'steady') =>
  tex(512, 512, seed, (g, rnd) => {
    const c = new THREE.Color(col);
    const hot = `#${c.clone().lerp(new THREE.Color('#fff2b0'), 0.55).getHexString()}`;
    const k = amount <= 0.005 ? 0 : amount < 0.5 ? 0.12 + 1.76 * amount : 1;   // out: the glow inside goes out too   // a dying fire: the chamber and the coals go dark too (no change at 0.5 and above)
    const deep = `#${c.clone().multiplyScalar(0.35 * k).getHexString()}`;
    const bg = g.createRadialGradient(256, 330, 20, 256, 300, 360);
    bg.addColorStop(0, `#${c.clone().multiplyScalar(0.8 * k).getHexString()}`); bg.addColorStop(0.6, deep); bg.addColorStop(1, '#1a0c06');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 512);
    if (round) {
      // no gravity: hot gas does not rise, so the flame becomes a soft ball around the fuel, blue at its rim
      const R = 150 * amount, cx = 256, cy = 300;
      const glow = g.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.7);
      glow.addColorStop(0, `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},0.55)`); glow.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = glow; g.fillRect(0, 0, 512, 512);
      g.fillStyle = '#5aa0ff'; g.globalAlpha = 0.85; g.beginPath(); g.arc(cx, cy, R * 1.04, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      g.fillStyle = `#${c.getHexString()}`; g.beginPath(); g.arc(cx, cy - R * 0.03, R * 0.97, 0, Math.PI * 2); g.fill();
      g.fillStyle = hot; g.beginPath(); g.arc(cx, cy - R * 0.05, R * 0.68, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(cx, cy - R * 0.06, R * 0.36, 0, Math.PI * 2); g.fill();
      return;
    }
    // coals
    for (let i = 0; i < 26; i++) {
      const x = 70 + rnd() * 372, y = 420 + rnd() * 70, r = 16 + rnd() * 24;
      g.fillStyle = k === 0 ? (rnd() < 0.5 ? '#1a1512' : '#221c18') : rnd() < 0.5 ? '#3a1408' : '#5a2210';   // cold ash when out
      g.beginPath(); g.ellipse(x, y, r, r * 0.7, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = hot; g.globalAlpha = (0.5 + rnd() * 0.5) * k;
      g.beginPath(); g.ellipse(x, y - r * 0.2, r * 0.45, r * 0.25, 0, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
    // flames: three layers of tongues
    const tongue = (x: number, base: number, hgt: number, wid: number, fill: string) => {
      g.fillStyle = fill;
      g.beginPath(); g.moveTo(x - wid, base);
      g.bezierCurveTo(x - wid * 1.1, base - hgt * 0.5, x - wid * 0.2, base - hgt * 0.7, x + wid * 0.15, base - hgt);
      g.bezierCurveTo(x + wid * 0.5, base - hgt * 0.6, x + wid * 1.2, base - hgt * 0.4, x + wid, base);
      g.closePath(); g.fill();
    };
    const H = 330 * amount;
    if (mood === 'flicker') {
      // small, ragged, leaning tongues with gaps between them: a fire that might go out
      if (amount <= 0.005) return;   // out: no flame at all
      if (amount < 0.06) {   // all that is left: one tiny flame
        g.save(); g.translate(205, 445); g.rotate((rnd() - 0.5) * 0.25); const fh = 40 + 500 * amount; tongue(0, 0, fh, 30, `#${c.getHexString()}`); tongue(2, 0, fh * 0.55, 15, hot); g.restore();   // between the bars
        return;
      }
      for (let i = 0; i < 4; i++) { g.save(); g.translate(120 + i * 90 + rnd() * 30, 445); g.rotate((rnd() - 0.5) * 0.7); tongue(0, 0, H * (0.3 + rnd() * 0.7), 26 + rnd() * 14, `#${c.getHexString()}`); tongue(4, 0, H * (0.2 + rnd() * 0.35), 15, hot); g.restore(); }
      return;
    }
    if (mood === 'blaze') {
      // a big fire seen through bars: few broad tongues of very different heights, leaning and licking past each other,
      // tips that split and curl, sparks above, so it can never read as a row of even shapes
      const lick = (x: number, base: number, hgt: number, wid: number, lean: number, fill: string) => {
        g.fillStyle = fill; g.beginPath(); g.moveTo(x - wid, base);
        g.bezierCurveTo(x - wid * 1.2, base - hgt * 0.45, x - wid * 0.1 + lean * 0.4, base - hgt * 0.62, x + lean * 0.7, base - hgt * 0.86);
        g.quadraticCurveTo(x + lean, base - hgt * 1.02, x + lean * 1.25, base - hgt);   // curled tip
        g.bezierCurveTo(x + lean * 0.5 + wid * 0.25, base - hgt * 0.6, x + wid * 1.25, base - hgt * 0.35, x + wid, base);
        g.closePath(); g.fill();
      };
      const spec = [[95, 0.55, 60, -40], [180, 1.15, 74, 34], [262, 0.78, 58, -28], [330, 1.05, 70, 46], [420, 0.5, 52, -24]];
      // darker reds between bright cores: the flame shapes must survive a bright grade
      g.fillStyle = '#160704'; g.fillRect(0, 0, 512, 512);
      spec.forEach(([x, h, w, l]) => lick(x + (rnd() - 0.5) * 16, 448, H * h * (0.9 + rnd() * 0.2), w, l, `#${c.clone().lerp(new THREE.Color('#b8240c'), 0.6).multiplyScalar(0.55).getHexString()}`));
      spec.forEach(([x, h, w, l]) => lick(x + 6, 448, H * h * 0.72, w * 0.6, l * 0.7, `#${c.clone().multiplyScalar(0.62).getHexString()}`));
      spec.forEach(([x, h, w, l]) => lick(x + 10, 450, H * h * 0.42, w * 0.3, l * 0.4, `#${c.clone().lerp(new THREE.Color('#fff2b0'), 0.4).multiplyScalar(0.7).getHexString()}`));
      g.fillStyle = hot;
      for (let i = 0; i < 14; i++) { g.globalAlpha = 0.5 + rnd() * 0.5; g.beginPath(); g.arc(80 + rnd() * 350, 60 + rnd() * 160, 2 + rnd() * 4, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
      return;
    }
    const n = mood === 'tall' ? 8 : 7;
    for (let i = 0; i < n; i++) tongue(60 + i * (390 / n) + rnd() * 18, 440, H * (mood === 'tall' ? 0.8 + rnd() * 0.3 : 0.6 + rnd() * 0.3), 46, `#${c.getHexString()}`);
    for (let i = 0; i < 6; i++) tongue(100 + i * 60 + rnd() * 20, 440, H * (0.45 + rnd() * 0.3), 32, hot);
    for (let i = 0; i < 4; i++) tongue(150 + i * 70 + rnd() * 20, 445, H * (0.25 + rnd() * 0.2), 20, '#fffbe6');
  });

// door outline as a 2D shape (round, arched or square), centred on 0,0
const doorShape = (shape: 'round' | 'arch' | 'square', w: number, h: number) => {
  const s = new THREE.Shape();
  if (shape === 'round') { s.absarc(0, 0, w / 2, 0, Math.PI * 2, false); return s; }
  if (shape === 'square') {
    const r = Math.min(w, h) * 0.12;
    s.moveTo(-w / 2 + r, -h / 2); s.lineTo(w / 2 - r, -h / 2); s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    s.lineTo(w / 2, h / 2 - r); s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2); s.lineTo(-w / 2 + r, h / 2);
    s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r); s.lineTo(-w / 2, -h / 2 + r); s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    return s;
  }
  const rr = w / 2;
  s.moveTo(-w / 2, -h / 2); s.lineTo(w / 2, -h / 2); s.lineTo(w / 2, h / 2 - rr);
  s.absarc(0, h / 2 - rr, rr, 0, Math.PI, false); s.lineTo(-w / 2, -h / 2);
  return s;
};

// potbelly profile (radius fraction, height fraction)
const BELLY: [number, number][] = [[0.0, 0], [0.82, 0], [0.9, 0.04], [0.98, 0.22], [1.0, 0.4], [0.95, 0.62], [0.82, 0.86], [0.78, 0.94], [0.84, 0.97], [0.8, 1.0], [0.0, 1.0]];
const bellyR = (f: number) => {
  for (let i = 1; i < BELLY.length - 1; i++) {
    const [r0, y0] = BELLY[i], [r1, y1] = BELLY[i + 1];
    if (f >= y0 && f <= y1) return r0 + (r1 - r0) * ((f - y0) / Math.max(1e-6, y1 - y0));
  }
  return 0.8;
};
export const stoveFrontZ = (d: StoveDesign, f: number) => {
  const b = d.body;
  if (b.shape === 'belly') return (b.w / 2) * bellyR(f);
  if (b.shape === 'octa') return (b.w / 2) * Math.cos(Math.PI / 8);
  return b.d / 2;
};
// where the rope ties: the top of the carry handle, in the character's own space (before at/rot/s)
export const stoveHandleTop = (d: StoveDesign): V3 => {
  const hs = d.handle.s ?? 1;
  const top = d.legs.h + d.body.h + (d.extras?.top ? 0.03 : 0);
  return [0, top + (d.handle.kind === 'bail' ? 0.2 * hs : 0.13 * hs), d.handle.z ?? 0];
};

const W: React.FC<{map?: THREE.Texture; c?: string}> = ({map, c = '#ffffff'}) => <meshStandardMaterial map={map ?? null} color={map ? '#ffffff' : c} />;

export const StoveModel: React.FC<{c: StoveChar}> = ({c}) => {
  const d = c.design, f = c.face, b = d.body;
  const bodyT = useMemo(() => ironTex(d, true), [d]);
  const partT = useMemo(() => ironTex({...d, seed: (d.seed ?? 3) + 7}, false), [d]);
  const fireAmt = f.fire ?? 1;
  const fT = useMemo(() => fireTex(d.fire, fireAmt, !!f.fireRound, (d.seed ?? 3) + 1, f.fireMood), [d.fire, fireAmt, f.fireRound, d.seed, f.fireMood]);
  const y0 = d.legs.h;
  const bodyGeo = useMemo(() => {
    if (b.shape === 'box') return new RoundedBoxGeometry(b.w, b.h, b.d, 5, b.r ?? 0.06);
    if (b.shape === 'octa') { const g = new THREE.CylinderGeometry(b.w / 2, b.w / 2, b.h, 8, 1); g.rotateY(Math.PI / 8); return g; }
    const pts = BELLY.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r * b.w / 2), (y - 0.5) * b.h));
    return new THREE.LatheGeometry(pts, 56);
  }, [b]);
  const doorG = useMemo(() => {
    const s = doorShape(d.door.shape, d.door.w, d.door.h);
    const hole = doorShape(d.door.shape, d.door.w * 0.78, d.door.h * 0.78);
    const frame = s.clone(); frame.holes = [new THREE.Path(hole.getPoints(48))];
    const fg = new THREE.ExtrudeGeometry(frame, {depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 40});
    // the window is a fine grid (so it can bend with the body) cut to the door shape by an alpha mask
    const sg = new THREE.ShapeGeometry(hole, 40); sg.computeBoundingBox();
    const bb = sg.boundingBox!;
    const bw = bb.max.x - bb.min.x, bh = bb.max.y - bb.min.y;
    const ig = new THREE.PlaneGeometry(bw, bh, 32, 32);
    ig.translate((bb.max.x + bb.min.x) / 2, (bb.max.y + bb.min.y) / 2, 0);
    const mc = document.createElement('canvas'); mc.width = mc.height = 256;
    const mg = mc.getContext('2d')!;
    mg.fillStyle = '#000'; mg.fillRect(0, 0, 256, 256); mg.fillStyle = '#fff'; mg.beginPath();
    hole.getPoints(64).forEach((q, i) => { const X = ((q.x - bb.min.x) / bw) * 256, Y = (1 - (q.y - bb.min.y) / bh) * 256; if (i) mg.lineTo(X, Y); else mg.moveTo(X, Y); });
    mg.closePath(); mg.fill();
    const mask = new THREE.CanvasTexture(mc);
    if (b.shape === 'belly') {
      // wrap the flat door onto the curved body so no edge floats off it
      const R0 = stoveFrontZ(d, d.door.y);
      for (const g of [fg, ig]) {
        const pa = g.getAttribute('position');
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const Ry = stoveFrontZ(d, d.door.y + y / b.h);
          const ph = x / Ry;
          pa.setXYZ(i, (Ry + z) * Math.sin(ph), y, (Ry + z) * Math.cos(ph) - R0);
        }
        pa.needsUpdate = true; g.computeVertexNormals();
      }
    }
    return {fg, ig, mask, iw: d.door.w * 0.78, ih: d.door.h * 0.78};
  }, [d.door, b]); // eslint-disable-line react-hooks/exhaustive-deps
  const doorY = y0 + b.h * d.door.y;
  const R0d = stoveFrontZ(d, d.door.y);
  const bendZ = (x: number) => (b.shape === 'belly' ? Math.sqrt(Math.max(0, R0d * R0d - x * x)) - R0d : 0);
  const bendA = (x: number) => (b.shape === 'belly' ? Math.asin(Math.max(-1, Math.min(1, x / R0d))) : 0);
  const doorZ = stoveFrontZ(d, d.door.y) + (b.shape === 'belly' ? 0.0 : 0.004);
  const eyeY = y0 + b.h * d.eyes.y;
  const eyeZ = stoveFrontZ(d, d.eyes.y);
  const look = f.look ?? [0, 0];
  // place each eye on the body surface, turned to its normal (around the body and along the slope of the profile)
  const eyeAt = (s: number) => {
    if (b.shape !== 'belly') return {position: [s * d.eyes.spread, eyeY, eyeZ + d.eyes.size * 0.08] as V3, rotation: new THREE.Euler(0, s * 0.06, 0)};
    const R = eyeZ, th = (s * d.eyes.spread) / R, sink = d.eyes.size * 0.2;
    const dRdy = (stoveFrontZ(d, d.eyes.y + 0.02) - stoveFrontZ(d, d.eyes.y - 0.02)) / (0.04 * b.h);
    const up = Math.atan(-dRdy);
    return {position: [(R - sink) * Math.sin(th), eyeY, (R - sink) * Math.cos(th)] as V3, rotation: new THREE.Euler(-up, th, 0, 'YXZ')};
  };
  const es = d.eyes.size;
  const lid = Math.max(0, Math.min(0.9, f.lid ?? 0.25));
  // eyes shut (upper lid nearly down and lower lid up): one solid iron lid over the whole eye, nothing shows through,
  // and a curved crease (an upside-down U: a happy closed eye)
  const shut = (f.lid ?? 0.25) >= 0.8 || (f.lid ?? 0.25) + (f.low ?? 0) >= 1.3;   // lids this far down are closed: solid iron, no pupil shows
  const happyShut = (f.lid ?? 0.25) + (f.low ?? 0) >= 1.3 && (f.low ?? 0) > 0.2;
  const brow = f.brow ?? 0;
  const hs = d.handle.s ?? 1;
  const top = y0 + b.h + (d.extras?.top ? 0.03 : 0);
  const ch = d.chimney;
  const legs = (d.legs.n === 4 ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, 0.15], [1, 0.15]]) as [number, number][];
  const lx = b.shape === 'belly' ? b.w * 0.3 : b.w * 0.34, lz = b.shape === 'belly' ? b.w * 0.3 : b.d * 0.3;
  const cBody = b.shape === 'belly' ? 1 : 1;
  return (
    <group userData={{stoveRoot: true}} position={c.at} rotation={c.rot} scale={c.s ?? 1}>
      {/* legs stay planted; the body leans and squashes above them */}
      {legs.map(([sx, sz], i) => (
        <group key={i} position={[sx * lx, 0, sz * lz]}>
          {d.legs.kind === 'block' && <mesh castShadow position={[0, d.legs.h / 2 + 0.01, 0]}><boxGeometry args={[0.1, d.legs.h + 0.02, 0.1]} /><W map={partT} /></mesh>}
          {d.legs.kind === 'block' && <mesh castShadow position={[0, 0.02, 0.01]}><boxGeometry args={[0.14, 0.04, 0.16]} /><W c={d.dark} /></mesh>}
          {d.legs.kind === 'peg' && <mesh castShadow position={[0, d.legs.h / 2 + 0.02, 0]}><cylinderGeometry args={[0.05, 0.06, d.legs.h, 20]} /><W map={partT} /></mesh>}
          {d.legs.kind === 'peg' && <mesh castShadow position={[0, 0.035, 0.04]} scale={[1, 0.55, 1.4]}><sphereGeometry args={[0.1, 24, 16]} /><W c={d.dark} /></mesh>}
          {d.legs.kind === 'claw' && (
            <mesh castShadow geometry={(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, d.legs.h + 0.02, 0), new THREE.Vector3(sx * 0.03, d.legs.h * 0.5, sz * 0.03), new THREE.Vector3(sx * 0.07, 0.05, sz * 0.07)]), 16, 0.035, 14))}><W map={partT} /></mesh>
          )}
          {d.legs.kind === 'claw' && <mesh castShadow position={[sx * 0.08, 0.035, sz * 0.08]}><sphereGeometry args={[0.05, 20, 14]} /><W c={d.dark} /></mesh>}
        </group>
      ))}
      <group position={[0, y0, 0]} rotation={[f.lean ?? 0, 0, f.tilt ?? 0]} scale={[1 + (f.squash ?? 0) * 0.5, 1 - (f.squash ?? 0), 1 + (f.squash ?? 0) * 0.5]}>
        <group position={[0, -y0, 0]}>
          <mesh geometry={bodyGeo} position={[0, y0 + b.h / 2, 0]} castShadow receiveShadow><W map={bodyT} /></mesh>
          {/* base plinth + band */}
          {b.shape !== 'belly' && <mesh position={[0, y0 + 0.025, 0]} castShadow>{b.shape === 'octa' ? (() => { const g = new THREE.CylinderGeometry(b.w * 0.54, b.w * 0.54, 0.05, 8); g.rotateY(Math.PI / 8); return <primitive object={g} attach="geometry" />; })() : <boxGeometry args={[b.w * 1.06, 0.05, b.d * 1.06]} />}<W c={d.dark} /></mesh>}
          {b.shape === 'belly' && <mesh position={[0, y0 + 0.015, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[b.w * 0.42, 0.025, 12, 56]} /><W c={d.dark} /></mesh>}
          {d.extras?.band != null && (b.shape === 'belly'
            ? <mesh position={[0, y0 + b.h * d.extras.band, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[stoveFrontZ(d, d.extras.band) + 0.005, 0.018, 12, 64]} /><W c={d.dark} /></mesh>
            : <mesh position={[0, y0 + b.h * d.extras.band, 0]}>{b.shape === 'octa' ? (() => { const g = new THREE.CylinderGeometry(b.w * 0.52, b.w * 0.52, 0.035, 8); g.rotateY(Math.PI / 8); return <primitive object={g} attach="geometry" />; })() : <boxGeometry args={[b.w * 1.02, 0.035, b.d * 1.02]} />}<W c={d.dark} /></mesh>)}
          {/* top plate */}
          {d.extras?.top && <mesh position={[0, y0 + b.h + 0.015, 0]} castShadow>{b.shape === 'octa' ? (() => { const g = new THREE.CylinderGeometry(b.w * 0.54, b.w * 0.54, 0.03, 8); g.rotateY(Math.PI / 8); return <primitive object={g} attach="geometry" />; })() : <boxGeometry args={[b.w * 1.04, 0.03, b.d * 1.04]} />}<W c={d.dark} /></mesh>}
          {b.shape === 'belly' && <mesh position={[0, y0 + b.h + 0.012, 0]} castShadow><cylinderGeometry args={[b.w * 0.42, b.w * 0.44, 0.025, 40]} /><W c={d.dark} /></mesh>}
          {/* rivets / bolts on the front corners */}
          {d.extras?.rivets && b.shape !== 'belly' && [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sy], i) => (
            <mesh key={i} position={[sx * b.w * 0.4, y0 + b.h / 2 + sy * b.h * 0.42, stoveFrontZ(d, 0.5) + 0.005]}><sphereGeometry args={[0.016, 12, 10]} /><W c={d.dark} /></mesh>
          ))}
          {/* the door: frame, hinge, latch, the fire behind bars */}
          <group position={[0, doorY, doorZ]}>
            <mesh geometry={doorG.fg} castShadow><W c={d.dark} /></mesh>
            <mesh userData={{ink: false, inkKeepMat: true}} geometry={doorG.ig} position={[0, 0, 0.012]}><meshBasicMaterial map={fT} alphaMap={doorG.mask} alphaTest={0.5} toneMapped={false} color={new THREE.Color(1.7, 1.6, 1.5)} /></mesh>
            {Array.from({length: d.door.bars ?? 0}, (_, i) => {
              const n = d.door.bars ?? 0, x = ((i + 1) / (n + 1) - 0.5) * doorG.iw;
              return <mesh key={i} position={[x, -doorG.ih * 0.06, 0.03 + bendZ(x)]} rotation={[0, bendA(x), 0]}><boxGeometry args={[0.016, doorG.ih * (d.door.shape === 'arch' ? 0.8 : 0.96), 0.016]} /><W c={d.dark} /></mesh>;
            })}
            <mesh position={[-d.door.w * 0.53, 0, 0.02 + bendZ(-d.door.w * 0.53)]}><cylinderGeometry args={[0.016, 0.016, d.door.h * 0.5, 12]} /><W c={d.dark} /></mesh>
            <mesh position={[d.door.w * 0.5, 0, 0.05 + bendZ(d.door.w * 0.5)]}><sphereGeometry args={[0.024, 14, 10]} /><W c={d.dark} /></mesh>
          </group>
          {(c.fireLight ?? 1) > 0 && <pointLight position={[0, doorY, doorZ + 0.3]} color={d.fire} intensity={0.35 * fireAmt * (c.fireLight ?? 1)} distance={1.6} decay={2} />}
          {/* air vent dial */}
          {d.extras?.vent && <mesh position={[0, doorY - d.door.h * 0.5 - 0.05, stoveFrontZ(d, Math.max(0.05, d.door.y - d.door.h / b.h * 0.6)) + 0.01]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.035, 0.035, 0.02, 20]} /><W c={d.dark} /></mesh>}
          {/* eyes: whites set into the iron, lids of iron (calm = heavy lids), pupils, a highlight, cast-iron brows */}
          {[-1, 1].map((s) => (
            <group key={s} {...eyeAt(s)}>
              <mesh scale={[1, 1.22, 0.4]}><sphereGeometry args={[es, 32, 22]} /><W c={d.eye} /></mesh>
              {shut && <>
                <mesh scale={[1.07, 1.29, 0.56]}><sphereGeometry args={[es, 32, 22]} /><W c={d.iron} /></mesh>
                {happyShut ? <mesh position={[0, -es * 0.28, es * 0.5]} rotation={[0, 0, 0]}><torusGeometry args={[es * 0.62, es * 0.075, 8, 28, Math.PI]} /><W c="#140d0a" /></mesh>
                  : <mesh position={[0, es * 0.75, es * 0.54]} rotation={[0, 0, Math.PI * 1.225]}><torusGeometry args={[es * 0.9, es * 0.07, 8, 28, Math.PI * 0.55]} /><W c="#140d0a" /></mesh>}
              </>}
              {!shut && <mesh userData={{ink: false}} position={[look[0] * es * 0.32, look[1] * es * 0.36 - es * 0.04, es * 0.36]} scale={[1, 1.18, 0.35]}><sphereGeometry args={[es * (0.42 + (f.pupil ?? 0.5) * 0.22), 22, 16]} /><W c={d.pupil} /></mesh>}
              {!shut && <mesh userData={{ink: false}} position={[look[0] * es * 0.32 + es * 0.16, look[1] * es * 0.36 + es * 0.18, es * 0.45]}><sphereGeometry args={[es * 0.12, 10, 8]} /><meshBasicMaterial color="#ffffff" /></mesh>}
              {!shut && lid > 0.02 && (
                <group rotation={[0, 0, -s * brow * 0.8]}>
                  <mesh scale={[1.07, 1.29, 0.52]} rotation={[0.08, 0, 0]}><sphereGeometry args={[es, 32, 16, 0, Math.PI * 2, 0, Math.PI * lid]} /><W c={d.iron} /></mesh>
                </group>
              )}
              {!shut && (f.low ?? 0) > 0.02 && (
                <mesh scale={[1.07, 1.29, 0.52]} rotation={[-0.08, 0, 0]}><sphereGeometry args={[es, 32, 16, 0, Math.PI * 2, Math.PI * (1 - (f.low ?? 0)), Math.PI * (f.low ?? 0)]} /><W c={d.iron} /></mesh>
              )}
              <mesh position={[0, es * 1.45 + (f.browY ?? 0), es * 0.2]} rotation={[0, 0, Math.PI / 2 - s * brow]} scale={[1, 1, 0.55]}><capsuleGeometry args={[es * 0.24 * (f.browW ?? 1), es * 1.35, 6, 12]} /><W c="#140d0a" /></mesh>
            </group>
          ))}
          {/* chimney: a flue out of the back shoulder that turns up (side), or a straight pipe from the top */}
          {ch.side && (() => {
            const a = (ch.side.angle * Math.PI) / 180, yb = y0 + b.h * ch.side.yf, R = stoveFrontZ(d, ch.side.yf);
            const bx = Math.sin(a) * R, bz = Math.cos(a) * R, ex = Math.sin(a) * (R + ch.side.out), ez = Math.cos(a) * (R + ch.side.out);
            const rise = top + ch.h - yb;
            return (
              <group>
                <mesh position={[(bx + ex) / 2, yb, (bz + ez) / 2]} rotation={[0, a, 0]} castShadow><cylinderGeometry args={[ch.r, ch.r, ch.side.out + 0.04, 24]} attach="geometry" onUpdate={(g) => g.rotateX(Math.PI / 2)} /><W map={partT} /></mesh>
                <mesh position={[ex, yb, ez]}><sphereGeometry args={[ch.r * 1.12, 24, 16]} /><W c={d.dark} /></mesh>
                <mesh position={[ex, yb + rise / 2, ez]} castShadow><cylinderGeometry args={[ch.r, ch.r * 1.05, rise, 24]} /><W map={partT} /></mesh>
                <mesh position={[ex, yb + rise * 0.55, ez]}><cylinderGeometry args={[ch.r * 1.18, ch.r * 1.18, 0.03, 24]} /><W c={d.dark} /></mesh>
                <mesh position={[(bx * 0.97 + bx) / 2, yb, (bz * 0.97 + bz) / 2]} rotation={[0, a, 0]}><cylinderGeometry args={[ch.r * 1.4, ch.r * 1.4, 0.03, 24]} attach="geometry" onUpdate={(g) => g.rotateX(Math.PI / 2)} /><W c={d.dark} /></mesh>
                {ch.cap === 'ring' && <mesh position={[ex, yb + rise, ez]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[ch.r * 1.05, ch.r * 0.22, 12, 32]} /><W c={d.dark} /></mesh>}
                {ch.cap === 'hat' && <mesh position={[ex, yb + rise + ch.r * 0.6, ez]} castShadow><coneGeometry args={[ch.r * 1.9, ch.r * 1.0, 28]} /><W c={d.dark} /></mesh>}
              </group>
            );
          })()}
          {!ch.side && <group position={[ch.x ?? 0, top, ch.z ?? -b.d * 0.2]} rotation={[0, 0, ch.tilt ?? 0]}>
            <mesh position={[0, ch.h / 2, 0]} castShadow><cylinderGeometry args={[ch.r, ch.r * 1.08, ch.h, 28]} /><W map={partT} /></mesh>
            <mesh position={[0, 0.02, 0]}><cylinderGeometry args={[ch.r * 1.35, ch.r * 1.45, 0.04, 28]} /><W c={d.dark} /></mesh>
            {ch.cap === 'ring' && <mesh position={[0, ch.h, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[ch.r * 1.05, ch.r * 0.22, 12, 32]} /><W c={d.dark} /></mesh>}
            {ch.cap === 'hat' && <mesh position={[0, ch.h + ch.r * 0.6, 0]} castShadow><coneGeometry args={[ch.r * 1.9, ch.r * 1.0, 28]} /><W c={d.dark} /></mesh>}
            {ch.cap === 'hat' && <mesh position={[0, ch.h + ch.r * 0.15, 0]}><cylinderGeometry args={[ch.r * 0.5, ch.r * 0.5, ch.r * 0.4, 12]} /><W c={d.dark} /></mesh>}
          </group>}
          {/* carry handle (the rope ties to its top) */}
          <group position={[0, top, d.handle.z ?? 0]}>
            {d.handle.kind === 'bail' ? (
              <>
                <mesh position={[0, 0.02, 0]} castShadow><torusGeometry args={[0.18 * hs, 0.02 * hs + 0.006, 12, 40, Math.PI]} /><W c={d.dark} /></mesh>
                <mesh userData={{anchor: 'handle'}} position={[0, 0.2 * hs, 0]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.03 * hs, 0.03 * hs, 0.13 * hs, 16]} /><W c="#6b4a33" /></mesh>
                {[-1, 1].map((s) => <mesh key={s} position={[s * 0.18 * hs, 0.02, 0]}><boxGeometry args={[0.04, 0.05, 0.04]} /><W c={d.dark} /></mesh>)}
              </>
            ) : (
              <>
                <mesh userData={{anchor: 'handle'}} position={[0, 0.07 * hs, 0]} rotation={[0, Math.PI / 2, 0]} castShadow><torusGeometry args={[0.065 * hs, 0.022 * hs, 12, 32]} /><W c={d.dark} /></mesh>
                <mesh position={[0, 0.005, 0]}><cylinderGeometry args={[0.04, 0.05, 0.02, 16]} /><W c={d.dark} /></mesh>
              </>
            )}
          </group>
        </group>
      </group>
    </group>
  );
};
