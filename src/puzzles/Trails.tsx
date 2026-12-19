// Glowing 3D trajectory trails. Fair by construction: every object gets the SAME tube style
// (radius from one rule, same glow, same dark outline); only the colour differs (its A/B/C colour).
// Drawn from `from` to the current sim time, and only when the caller shows them (the reveal).
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {SimData} from './types';
import {poseAt} from './data';

export const TRAIL_GLOW = 1.15; // just over 1: keeps the hue, and only trails reach the bloom threshold

export const Trails: React.FC<{sim: SimData; from: number; st: number; radius: number}> = ({sim, from, st, radius}) => {
  // each trail takes its own object's colour (the colour the viewer already links to A / B / C)
  const objs = (sim as unknown as {objects: {key: string; noSize?: boolean; shape: string; color?: string}[]}).objects;
  const mats = useMemo(() => {
    const m: Record<string, THREE.Material> = {};
    for (const o of objs) {
      const c = new THREE.Color(o.color ?? '#ffffff').multiplyScalar(TRAIL_GLOW);
      m[o.key] = new THREE.MeshBasicMaterial({color: c, toneMapped: false});
    }
    m.__outline = new THREE.MeshBasicMaterial({color: '#120d24', side: THREE.BackSide});
    return m;
  }, [objs]);
  if (st <= from + 0.01) return null;
  const P = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const out: React.ReactNode[] = [];
  objs.forEach((o, i) => {
    if (o.noSize || o.shape !== 'sphere') return;
    const n = Math.max(2, Math.ceil((st - from) * 90));
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= n; k++) {
      poseAt(sim, i, from + ((st - from) * k) / n, P, Q);
      pts.push(P.clone());
    }
    // drop repeated points (object at rest) so the tube stays well-formed
    const clean = pts.filter((p, k) => k === 0 || p.distanceTo(pts[k - 1]) > 1e-4);
    if (clean.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(clean);
    const seg = Math.min(600, clean.length * 3);
    out.push(
      <group key={o.key}>
        <mesh material={mats.__outline}>
          <tubeGeometry args={[curve, seg, radius * 1.55, 12, false]} />
        </mesh>
        <mesh material={mats[o.key]}>
          <tubeGeometry args={[curve, seg, radius, 12, false]} />
        </mesh>
      </group>,
    );
  });
  return <group>{out}</group>;
};
