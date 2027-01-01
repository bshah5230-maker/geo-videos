// Evaluate the pose system (motionAt) for many times and print every joint as JSON (generic tool, no story content).
// Usage: node dump.cjs in.json out.json   in: {cfg, times: [..], cams: [{t, pos, target, fov}], path?: [{t, at, yaw}]}
// (path: the character's place over time, as the scene moves it; linear between samples)
import * as fs from 'fs';
import * as THREE from 'three';
import {motionAt} from '../../src/mascot/motion';
const [inp, outp] = process.argv.slice(2);
const d = JSON.parse(fs.readFileSync(inp, 'utf8'));
const cams: {t: number; pos: number[]; target: number[]; fov: number}[] = d.cams;
let T = 0;
const camAt = () => {
  let j = 0; while (j < cams.length - 1 && cams[j + 1].t <= T) j++;
  const a = cams[j], b = cams[Math.min(cams.length - 1, j + 1)], u = b.t > a.t ? Math.max(0, Math.min(1, (T - a.t) / (b.t - a.t))) : 0;
  const L = (p: number[], q: number[]) => new THREE.Vector3(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u);
  return {pos: L(a.pos, b.pos), target: L(a.target, b.target), fov: a.fov};
};
const world = {camAt};
const out: unknown[] = [];
for (const t of d.times as number[]) {
  T = t;
  const P: {t: number; at: number[]; yaw: number}[] | undefined = d.path;
  let cfg = d.cfg;
  if (P?.length) {
    let j = 0; while (j < P.length - 2 && P[j + 1].t <= t) j++;
    const a = P[j], b = P[j + 1] ?? a, u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
    let dy = b.yaw - a.yaw; while (dy > 180) dy -= 360; while (dy < -180) dy += 360;
    cfg = {...cfg, at: a.at.map((v, k) => v + (b.at[k] - v) * u), yaw: a.yaw + dy * u};
  }
  const ms = motionAt(cfg, world as never, t);
  const J: Record<string, number[]> = {};
  for (const [k, q] of Object.entries(ms.joints)) if (q) J[k] = [q.x, q.y, q.z, q.w].map((v) => Math.round(v * 1e5) / 1e5);
  out.push({t, J, p: ms.pelvisPos, r: ms.rootPos, y: ms.rootYaw, h: [ms.hands.L, ms.hands.R], f: ms.live, sl: ms.shoulderLift, sq: ms.squash});
}
fs.writeFileSync(outp, JSON.stringify(out));
