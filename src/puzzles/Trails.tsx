// Glowing 3D trajectory trails. Fair by construction: every object gets the SAME trail style
// (one radius rule, one glow, one fade); only the colour differs (the object's own colour).
// Drawn from `from` to the current sim time, and only when the caller shows them (the reveal).
//
// neon (dark rooms): bright near-white core + the object's colour as an outer glow, bloom on,
//   the tail fades out with age, a few tiny sparks at the head. No outline.
// outlined (bright rooms): solid colour core + a dark outline so it reads on light walls.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {SimData} from './types';
import {poseAt} from './data';

export const TRAIL_GLOW = 1.15; // outlined style: just over 1, keeps the hue, only trails bloom

type Obj = {key: string; noSize?: boolean; shape: string; color?: string};

const curveOf = (sim: SimData, i: number, a: number, b: number) => {
  const P = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const n = Math.max(2, Math.ceil((b - a) * 120));
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k <= n; k++) {
    poseAt(sim, i, a + ((b - a) * k) / n, P, Q);
    pts.push(P.clone());
  }
  const clean = pts.filter((p, k) => k === 0 || p.distanceTo(pts[k - 1]) > 1e-4);
  return clean.length < 2 ? null : {curve: new THREE.CatmullRomCurve3(clean), n: clean.length};
};

export const Trails: React.FC<{sim: SimData; from: number; st: number; radius: number; style?: 'neon' | 'outlined'; fade?: number}> = ({sim, from, st, radius, style = 'outlined', fade = 1.2}) => {
  const objs = (sim as unknown as {objects: Obj[]}).objects;
  const mats = useMemo(() => {
    const m: Record<string, {core: THREE.Material; glow: THREE.Material[]; spark?: THREE.Material}> = {};
    for (const o of objs) {
      const c = new THREE.Color((o as {trailColor?: string}).trailColor ?? o.color ?? '#ffffff');
      if (style === 'neon') {
        const add = {toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, vertexColors: true} as const;
        // white-hot core (slight tint), then two halos in the object's colour; HDR values > 1 feed the bloom
        const core = new THREE.MeshBasicMaterial({color: new THREE.Color('#ffffff').lerp(c, 0.15).multiplyScalar(4), ...add});
        // soft halo: brightest where the tube faces the camera, fading to nothing at its edges (no hard stripes)
        const halo = (k: number, p: number) =>
          new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            vertexColors: true,
            uniforms: {col: {value: c.clone().multiplyScalar(k)}},
            vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalMatrix*normal; vV = -mv.xyz; vC = color; gl_Position = projectionMatrix*mv; }',
            fragmentShader: `uniform vec3 col; varying vec3 vN; varying vec3 vV; varying vec3 vC; void main(){ float e = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float f = pow(max(e, 1e-4), ${p.toFixed(1)}); gl_FragColor = vec4(clamp(col * f * vC.r, 0.0, 8.0), 1.0); }`,
          });
        const glow = [halo(0.9, 3.0), halo(2.4, 2.0)];
        m[o.key] = {core, glow, spark: new THREE.MeshBasicMaterial({color: new THREE.Color('#ffffff').lerp(c, 0.3).multiplyScalar(3), toneMapped: false})};
      } else {
        m[o.key] = {core: new THREE.MeshBasicMaterial({color: c.clone().multiplyScalar(TRAIL_GLOW), toneMapped: false}), glow: [new THREE.MeshBasicMaterial({color: '#120d24', side: THREE.BackSide})]};
      }
    }
    return m;
  }, [objs, style]);
  if (st <= from + 0.01) return null;
  const out: React.ReactNode[] = [];
  objs.forEach((o, i) => {
    if (o.noSize || (o.shape !== 'sphere' && !(o as {trail?: boolean}).trail)) return;
    const mm = mats[o.key];
    if (style === 'outlined') {
      const c = curveOf(sim, i, from, st);
      if (!c) return;
      const seg = Math.min(600, c.n * 3);
      out.push(
        <group key={o.key}>
          <mesh material={mm.glow[0]}>
            <tubeGeometry args={[c.curve, seg, radius * 1.55, 12, false]} />
          </mesh>
          <mesh material={mm.core}>
            <tubeGeometry args={[c.curve, seg, radius, 12, false]} />
          </mesh>
        </group>,
      );
      return;
    }
    // neon: ONE continuous tube over the newest `fade` seconds; vertex colours fade it to nothing
    // toward the old end (additive, so faded = invisible: a smooth tail, no bands)
    const tail = Math.max(from, st - fade);
    // the head stops at the object's surface: a glowing tube must never show through (or bloom inside) the object
    let head = st;
    const r0 = (o as {shape?: string; size?: number[]}).shape === 'sphere' ? ((o as {size?: number[]}).size?.[0] ?? 0) : 0;
    if (r0 > 0) {
      const A = new THREE.Vector3();
      const B = new THREE.Vector3();
      const Qh = new THREE.Quaternion();
      poseAt(sim, i, st, A, Qh);
      for (let k = 1; k <= Math.ceil((st - tail) * 240) + 1; k++) {
        head = st - k / 240;
        if (head <= tail) break;
        poseAt(sim, i, head, B, Qh);
        if (B.distanceTo(A) >= r0 * 1.15) break;
      }
    }
    if (head <= tail + 1e-3) return;
    const c = curveOf(sim, i, tail, head);
    if (!c) return;
    const g: React.ReactNode[] = [];
    const seg = Math.min(400, Math.max(16, c.n * 2));
    for (const [w, mat] of [[2.8, mm.glow[0]], [1.5, mm.glow[1]], [0.55, mm.core]] as [number, THREE.Material][]) {
      const geo = new THREE.TubeGeometry(c.curve, seg, radius * w, 16, false);
      const n = geo.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let v = 0; v < n; v++) {
        const u = Math.floor(v / 17) / seg; // 0 = oldest, 1 = head
        const k = Math.pow(u, 1.8);
        col[3 * v] = col[3 * v + 1] = col[3 * v + 2] = k;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.push(<mesh key={`t${w}`} geometry={geo} material={mat} />);
    }
    // tiny sparks shed by the head (seeded, so every render of a frame is identical)
    const P = new THREE.Vector3();
    const Q = new THREE.Quaternion();
    for (let k = 0; k < 7; k++) {
      const born = st - 0.03 * (k + 1);
      if (born < from) continue;
      poseAt(sim, i, born, P, Q);
      const age = st - born;
      const h = Math.sin((k + 1) * 12.9898 + Math.floor(born * 40) * 78.233) * 43758.5453;
      const r1 = h - Math.floor(h);
      const r2 = Math.abs((h * 7.13) % 1);
      g.push(
        <mesh key={`s${k}`} material={mm.spark} position={[P.x + (r1 - 0.5) * age * 1.6, P.y + (r2 - 0.5) * age * 1.6 - age * 0.4, P.z + (r1 - r2) * age]}>
          <sphereGeometry args={[radius * 0.35 * Math.max(0.1, 1 - age / 0.25), 6, 6]} />
        </mesh>,
      );
    }
    out.push(<group key={o.key}>{g}</group>);
  });
  return <group>{out}</group>;
};
