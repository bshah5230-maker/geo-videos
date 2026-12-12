// three.quarks effects, stepped deterministically: for every effect active at this sim time we
// restart its particle system and step it from the event time to now at a fixed dt, with
// Math.random temporarily replaced by a PRNG seeded from events.json. Same frame → same pixels.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {
  ApplyForce,
  BatchedRenderer,
  ColorOverLife,
  ColorRange,
  ConstantValue,
  IntervalValue,
  ParticleSystem,
  RenderMode,
  SizeOverLife,
  PiecewiseBezier,
  Bezier,
  SphereEmitter,
  ConeEmitter,
  Gradient,
  Vector3 as QV3,
  Vector4 as QV4,
} from 'three.quarks';
import type {SimEvent} from './types';

type Kind = 'impact' | 'spark' | 'dust' | 'ice' | 'neon' | 'elim' | 'stomp' | 'confetti';
const LIFE: Record<Kind, number> = {impact: 0.7, spark: 0.5, dust: 0.9, ice: 0.8, neon: 0.6, elim: 1.1, stomp: 1.2, confetti: 2.0};
const STEP = 1 / 60;

const mulberry32 = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const dotTexture = () => {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
      const a = Math.max(0, 1 - d) ** 1.6;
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

const makeSystem = (kind: Kind, mat: THREE.Material, gravity: number) => {
  const spec: Record<Kind, {n: number; life: [number, number]; speed: [number, number]; size: [number, number]; c0: string; c1: string; g: number; r: number; cone?: boolean}> = {
    impact: {n: 26, life: [0.3, 0.7], speed: [3, 8], size: [0.12, 0.3], c0: '#fff4d6', c1: '#ff7a1a', g: 6, r: 0.3},
    spark: {n: 10, life: [0.2, 0.5], speed: [2, 5], size: [0.05, 0.12], c0: '#ffffff', c1: '#ffb703', g: 9, r: 0.1},
    dust: {n: 8, life: [0.5, 0.9], speed: [0.4, 1.4], size: [0.4, 0.9], c0: '#c79a6b', c1: '#5e3b28', g: -0.3, r: 0.3, cone: true},
    ice: {n: 8, life: [0.4, 0.8], speed: [0.6, 2.0], size: [0.12, 0.3], c0: '#ffffff', c1: '#5ff2ff', g: 1.5, r: 0.25, cone: true},
    neon: {n: 5, life: [0.3, 0.6], speed: [0.3, 1.0], size: [0.1, 0.22], c0: '#2de2ff', c1: '#ff2bd6', g: 0, r: 0.2, cone: true},
    elim: {n: 40, life: [0.6, 1.1], speed: [2, 6], size: [0.15, 0.35], c0: '#ffffff', c1: '#ff2b4a', g: 2, r: 0.5},
    stomp: {n: 40, life: [0.6, 1.2], speed: [4, 9], size: [0.4, 1.0], c0: '#d8c3a5', c1: '#3a2a20', g: 2, r: 1.0, cone: true},
    confetti: {n: 70, life: [1.2, 2.0], speed: [4, 10], size: [0.12, 0.25], c0: '#ffd166', c1: '#ff2bd6', g: 5, r: 0.6, cone: true},
  };
  const s = spec[kind];
  const ps = new ParticleSystem({
    duration: 1,
    looping: false,
    worldSpace: true,
    startLife: new IntervalValue(s.life[0], s.life[1]),
    startSpeed: new IntervalValue(s.speed[0], s.speed[1]),
    startSize: new IntervalValue(s.size[0], s.size[1]),
    startColor: new ColorRange(col(s.c0), col(s.c1)),
    emissionOverTime: new ConstantValue(0),
    emissionBursts: [{time: 0, count: new ConstantValue(s.n), cycle: 1, interval: 0.01, probability: 1}],
    shape: s.cone ? new ConeEmitter({radius: s.r, angle: 0.6, thickness: 1}) : new SphereEmitter({radius: s.r, thickness: 1}),
    material: mat,
    renderMode: RenderMode.BillBoard,
  });
  ps.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(1, 0.9, 0.5, 0), 0]])));
  ps.addBehavior(new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0], [new QV3(1, 1, 1), 1]], [[1, 0], [0, 1]])));
  if (s.g !== 0) ps.addBehavior(new ApplyForce(new QV3(0, -1, 0), new ConstantValue(s.g * gravity)));
  // Cone emitters point up the local +Y after this rotation.
  ps.emitter.rotation.x = -Math.PI / 2;
  return ps;
};

const kindOf = (e: SimEvent): Kind | null => {
  switch (e.type) {
    case 'knock':
      return 'impact';
    case 'eliminated':
      return e.reason === 'fell' ? 'elim' : null;
    case 'stomp':
      return 'stomp';
    case 'finish':
      return e.place === 1 ? 'confetti' : 'spark';
    case 'boulder':
      return 'dust';
    case 'trail':
      return (e.kind as Kind) ?? null;
    default:
      return null;
  }
};

export const Particles: React.FC<{events: SimEvent[]; st: number; gravity: number; racerPos: (i: number) => [number, number, number] | null}> = ({events, st, gravity, racerPos}) => {
  const ctx = useMemo(() => {
    const mat = new THREE.MeshBasicMaterial({map: dotTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false});
    const renderer = new BatchedRenderer();
    // Emitters live under a detached Scene: quarks requires a Scene ancestor, and only the
    // BatchedRenderer (added to the real scene below) draws anything.
    const holder = new THREE.Scene();
    const pool = new Map<number, ParticleSystem>();
    const effects = events
      .map((e, i) => ({e, i, kind: kindOf(e)}))
      .filter((x): x is {e: SimEvent; i: number; kind: Kind} => x.kind !== null);
    return {mat, renderer, holder, pool, effects};
  }, [events]);

  // Step every effect alive at this sim time (runs during render: deterministic, no clock).
  const realRandom = Math.random;
  const active = new Set<number>();
  try {
    for (const {e, i, kind} of ctx.effects) {
      const age = st - e.t;
      if (age < 0 || age > LIFE[kind]) continue;
      active.add(i);
      let ps = ctx.pool.get(i);
      if (!ps) {
        ps = makeSystem(kind, ctx.mat, gravity);
        ctx.holder.add(ps.emitter);
        ctx.renderer.addSystem(ps);
        ctx.pool.set(i, ps);
      }
      const p = e.pos ?? (e.racer !== undefined ? racerPos(e.racer) : null);
      if (!p) continue;
      ps.emitter.position.set(p[0], p[1] - (kind === 'stomp' ? 0 : 0.3), p[2]);
      ps.emitter.updateMatrixWorld(true);
      Math.random = mulberry32(e.seed);
      ps.restart();
      ps.play();
      const steps = Math.floor(age / STEP);
      const step = (ps as unknown as {update: (d: number) => void}).update.bind(ps);
      for (let k = 0; k < steps; k++) step(STEP);
      const rest = age - steps * STEP;
      if (rest > 1e-5) step(rest);
    }
  } finally {
    Math.random = realRandom;
  }
  // Retire systems that are no longer alive.
  for (const [i, ps] of ctx.pool) {
    if (!active.has(i)) {
      ctx.renderer.deleteSystem(ps);
      ctx.holder.remove(ps.emitter);
      ctx.pool.delete(i);
    }
  }
  for (const b of ctx.renderer.batches) b.update();
  return <primitive object={ctx.renderer} />;
};
