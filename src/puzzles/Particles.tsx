// three.quarks effects for a bright studio (normal blending, so puffs read on a white floor),
// stepped deterministically from each effect's start time with a seeded PRNG (same method as
// the tournament engine): same frame → same pixels.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {ApplyForce, BatchedRenderer, ColorOverLife, ColorRange, ConeEmitter, ConstantValue, Gradient, IntervalValue, ParticleSystem, PiecewiseBezier, Bezier, RenderMode, SizeOverLife, SphereEmitter, Vector3 as QV3, Vector4 as QV4} from 'three.quarks';

export type FxKind = 'dust' | 'confetti';
export interface FxEvent {
  t: number; // in the clock passed as `now`
  kind: FxKind;
  pos: [number, number, number];
  scale: number;
  seed: number;
}
const LIFE: Record<FxKind, number> = {dust: 1.2, confetti: 2.2};
const STEP = 1 / 60;
const mulberry32 = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const dot = (square: boolean) => {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const a = square ? (Math.abs(x - n / 2) < 11 && Math.abs(y - n / 2) < 7 ? 1 : 0) : Math.max(0, 1 - d) ** 1.4;
      data.set([255, 255, 255, Math.round(a * 255)], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.needsUpdate = true;
  return t;
};
const col = (hex: string, a = 1) => {
  const c = new THREE.Color(hex);
  return new QV4(c.r, c.g, c.b, a);
};

const make = (kind: FxKind, scale: number, mats: Record<FxKind, THREE.Material>) => {
  const dust = kind === 'dust';
  const ps = new ParticleSystem({
    duration: 1,
    looping: false,
    worldSpace: true,
    startLife: new IntervalValue(dust ? 0.6 : 1.4, dust ? 1.2 : 2.2),
    startSpeed: new IntervalValue((dust ? 0.4 : 2.5) * scale, (dust ? 1.3 : 5.5) * scale),
    startSize: new IntervalValue((dust ? 0.12 : 0.05) * scale, (dust ? 0.3 : 0.1) * scale),
    startColor: dust ? new ColorRange(col('#c9ced6', 0.55), col('#e6e9ee', 0.4)) : new ColorRange(col('#ff5a5f'), col('#3a86ff')),
    emissionOverTime: new ConstantValue(0),
    emissionBursts: [{time: 0, count: new ConstantValue(dust ? 18 : 60), cycle: 1, interval: 0.01, probability: 1}],
    shape: dust ? new SphereEmitter({radius: 0.15 * scale, thickness: 1}) : new ConeEmitter({radius: 0.1 * scale, angle: 0.5, thickness: 1}),
    material: mats[kind],
    renderMode: RenderMode.BillBoard,
  });
  ps.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(dust ? 0.5 : 1, dust ? 1 : 1, dust ? 1.3 : 0.9, dust ? 1.5 : 0.6), 0]])));
  ps.addBehavior(new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0], [new QV3(1, 1, 1), 1]], [[1, 0], [dust ? 0 : 0.6, 1]])));
  ps.addBehavior(new ApplyForce(new QV3(0, -1, 0), new ConstantValue((dust ? 0.6 : 4) * scale)));
  ps.emitter.rotation.x = -Math.PI / 2;
  return ps;
};

export const Particles: React.FC<{events: FxEvent[]; now: number}> = ({events, now}) => {
  const ctx = useMemo(() => {
    const mats: Record<FxKind, THREE.Material> = {
      dust: new THREE.MeshBasicMaterial({map: dot(false), transparent: true, depthWrite: false}),
      confetti: new THREE.MeshBasicMaterial({map: dot(true), transparent: true, depthWrite: false, side: THREE.DoubleSide}),
    };
    return {mats, renderer: new BatchedRenderer(), holder: new THREE.Scene(), pool: new Map<number, ParticleSystem>()};
  }, []);
  const real = Math.random;
  const active = new Set<number>();
  try {
    events.forEach((e, i) => {
      const age = now - e.t;
      if (age < 0 || age > LIFE[e.kind]) return;
      active.add(i);
      let ps = ctx.pool.get(i);
      if (!ps) {
        ps = make(e.kind, e.scale, ctx.mats);
        ctx.holder.add(ps.emitter);
        ctx.renderer.addSystem(ps);
        ctx.pool.set(i, ps);
      }
      ps.emitter.position.set(...e.pos);
      ps.emitter.updateMatrixWorld(true);
      Math.random = mulberry32(e.seed);
      ps.restart();
      ps.play();
      const step = (ps as unknown as {update: (d: number) => void}).update.bind(ps);
      const n = Math.floor(age / STEP);
      for (let k = 0; k < n; k++) step(STEP);
      if (age - n * STEP > 1e-5) step(age - n * STEP);
    });
  } finally {
    Math.random = real;
  }
  for (const [i, ps] of ctx.pool)
    if (!active.has(i)) {
      ctx.renderer.deleteSystem(ps);
      ctx.holder.remove(ps.emitter);
      ctx.pool.delete(i);
    }
  for (const b of ctx.renderer.batches) b.update();
  return <primitive object={ctx.renderer} />;
};
