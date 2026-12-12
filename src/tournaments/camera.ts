// GSAP camera choreography. A paused timeline holds shot weights; each frame we seek it to the
// video time (deterministic) and blend the candidate cameras: opener crane, chase, side angle,
// slow-mo hero, boss and finish. Shot changes snap to music beats.
import gsap from 'gsap';
import {Loaded, isSlow, nearestBeat, sampleAt, simTimeAt, actAtVideo} from './data';
import type {V3} from './types';

export interface CamState {
  pos: V3;
  target: V3;
  fov: number;
  flash: number; // 0..1 white flash for act transitions
}

type Shot = 'opener' | 'chase' | 'side' | 'hero' | 'boss' | 'finish';
const SHOTS: Shot[] = ['opener', 'chase', 'side', 'hero', 'boss', 'finish'];

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const X: V3 = [1, 0, 0];

export const buildCamera = (L: Loaded) => {
  const {sim, beats, events} = L;
  const B = beats.beats;
  const rig: Record<string, number> = {opener: 1, chase: 0, side: 0, hero: 0, boss: 0, finish: 0, crane: 1, flash: 0};
  const tl = gsap.timeline({paused: true});
  const cut = (t: number, shot: Shot, dur = 0.8, ease = 'power2.inOut') => {
    const to: Record<string, number> = {};
    for (const s of SHOTS) to[s] = s === shot ? 1 : 0;
    tl.to(rig, {...to, duration: Math.max(0.001, dur), ease}, Math.max(0, t));
  };

  for (const a of sim.acts) {
    const T = (x: number) => nearestBeat(B, a.v0 + x);
    const slowV0 = a.v0 + (a.slow.s - a.s0);
    const slowV1 = slowV0 + (a.slow.e - a.slow.s) / sim.slowFactor;
    // Opener crane: high and wide, swooping down to race height.
    cut(a.v0, 'opener', 0.001);
    tl.fromTo(rig, {crane: 1}, {crane: 0, duration: a.i === 0 ? 4.2 : 2.4, ease: 'power3.out', immediateRender: false}, a.v0);
    // Act transition flash.
    if (a.i > 0) {
      tl.fromTo(rig, {flash: 0}, {flash: 1, duration: 0.12, ease: 'power1.in', immediateRender: false}, a.v0 - 0.12);
      tl.to(rig, {flash: 0, duration: 0.45, ease: 'power2.out'}, a.v0);
    }
    const plan: [number, Shot, number][] =
      a.i === 0
        ? [[T(4.2), 'chase', 1.0], [T(9.0), 'side', 0.8], [T(12.5), 'chase', 0.8]]
        : [[T(2.4), 'chase', 1.0], [T(7.5), 'side', 0.8], [T(11.0), 'chase', 0.8]];
    if (a.theme === 'boss') {
      // Boss shot as the field reaches the Titan; finish shot before the photo finish.
      const boss = sim.objects.findIndex((o) => o.kind === 'boss');
      plan.length = 1;
      if (boss >= 0) plan.push([T(slowV0 - a.v0 - 8.5), 'boss', 0.9]);
      plan.push([T(slowV0 - a.v0 - 3.0), 'finish', 0.9]);
    }
    for (const [t, shot, d] of plan) if (t < slowV0 - 0.3) cut(t, shot, d);
    // Slow-mo: hard cut to the hero angle, then back.
    cut(slowV0, a.slow.kind === 'photo_finish' ? 'finish' : 'hero', 0.001);
    if (a.slow.kind !== 'photo_finish') cut(slowV1, a.theme === 'boss' ? 'finish' : 'chase', 0.6);
  }

  const bossIdx = sim.objects.findIndex((o) => o.kind === 'boss');

  return (vt: number): CamState => {
    tl.seek(Math.max(0, vt), false);
    const a = actAtVideo(sim, vt);
    const st = simTimeAt(sim, vt);
    const ar = a.arena;
    const fwd = ar.fwd;
    const up = ar.up;
    const origin = ar.origin;
    // Focus: weighted top-3 of the field, smoothed over a short window.
    const focusAt = (s: number): V3 => {
      const smp = sampleAt(L, s);
      const live = smp.racers
        .map((r, k) => ({k, r, p: (r.pos[1] - origin[1]) * fwd[1] + (r.pos[2] - origin[2]) * fwd[2]}))
        .filter((x) => x.r.state !== 3 && x.r.pos[1] > -500)
        .sort((x, y) => y.p - x.p);
      if (!live.length) return add(origin, fwd, 5);
      const w = [0.75, 0.15, 0.1];
      let acc: V3 = [0, 0, 0];
      let ws = 0;
      live.slice(0, 3).forEach((x, i) => {
        acc = add(acc, x.r.pos, w[i]);
        ws += w[i];
      });
      return [acc[0] / ws, acc[1] / ws, acc[2] / ws];
    };
    const f0 = focusAt(Math.max(a.s0, st - 0.25));
    const f1 = focusAt(Math.max(a.s0, st - 0.1));
    const f2 = focusAt(st);
    const focus: V3 = [(f0[0] + f1[0] + f2[0]) / 3, (f0[1] + f1[1] + f2[1]) / 3, (f0[2] + f1[2] + f2[2]) / 3];

    const cands: Record<Shot, [V3, V3, number]> = {} as never;
    // Opener crane over the start line.
    const grid = add(origin, fwd, -4); // the start grid sits just behind the line
    const c = rig.crane;
    cands.opener = [add(add(add(grid, up, 3.2 + 22 * c), fwd, -11 - 10 * c), X, 3 + 9 * c), add(add(grid, fwd, 3 + 9 * (1 - c)), up, 0.5), 50];
    // Chase: behind and above the leaders.
    // Higher in the stadium so swinging hammer heads never pass right across the lens.
    const chaseUp = a.theme === 'neon' ? 6.2 : 4.0;
    cands.chase = [add(add(add(focus, fwd, a.theme === 'neon' ? -11 : -9.5), up, chaseUp), X, 1.4), add(add(focus, fwd, 7), up, 0.6), 52];
    // Side angle: track alongside the pack.
    // In walled arenas (canyon) the side camera stays inside the walls, higher up.
    const sideX = a.arena.walls ? a.arena.width / 2 - 1.2 : a.arena.width / 2 + 5.5;
    cands.side = [add(add(add(focus, X, sideX), up, a.arena.walls ? 5.0 : 2.4), fwd, a.arena.walls ? -3 : 1.0), add(focus, up, 0.6), a.arena.walls ? 54 : 46];
    // Hero (slow-mo): low and close on the knocked racer.
    const ev = a.slow.event !== null ? events.events[a.slow.event] : null;
    let heroAt: V3 = focus;
    if (ev && ev.racer !== undefined) heroAt = sampleAt(L, Math.min(st, a.s1 - 0.01)).racers[ev.racer].pos;
    else if (ev?.pos) heroAt = ev.pos;
    cands.hero = [add(add(add(heroAt, X, 5.5), up, 1.4), fwd, -3.5), add(heroAt, up, 0.5), 40];
    // Boss: low angle from in front of the Titan.
    let bossPos: V3 = add(origin, fwd, 90);
    if (bossIdx >= 0) bossPos = sampleAt(L, st).objects[bossIdx].pos;
    // In front of the Titan, looking back at the racers charging toward it.
    cands.boss = [add(add(add(bossPos, fwd, 9), up, 3.0), X, 4.5), add(add(bossPos, fwd, -12), up, 0.8), 52];
    // Finish: low at the line, looking back down the track.
    const fz = ar.finishZ ?? ar.length - 20;
    const line = add(origin, fwd, fz);
    cands.finish = [add(add(add(line, fwd, 7), X, 4.2), up, 1.0), add(add(line, fwd, -4), up, 0.7), 44];

    let pos: V3 = [0, 0, 0];
    let target: V3 = [0, 0, 0];
    let fov = 0;
    let ws = 0;
    for (const s of SHOTS) {
      const w = rig[s];
      if (w <= 0.0001) continue;
      pos = add(pos, cands[s][0], w);
      target = add(target, cands[s][1], w);
      fov += cands[s][2] * w;
      ws += w;
    }
    if (ws < 1e-4) [pos, target, fov, ws] = [cands.chase[0], cands.chase[1], cands.chase[2], 1];
    pos = [pos[0] / ws, pos[1] / ws, pos[2] / ws];
    target = [target[0] / ws, target[1] / ws, target[2] / ws];
    fov /= ws;
    // Stomp shake (deterministic, decays over 0.6 s of video).
    for (const e of events.events) {
      if (e.type !== 'stomp') continue;
      const d = vt - e.vt;
      if (d >= 0 && d < 0.6) {
        const k = (1 - d / 0.6) * 0.35;
        pos = add(pos, [Math.sin(vt * 90) * k, Math.cos(vt * 77) * k * 0.6, 0]);
      }
    }
    // Keep the camera in a safe sideways corridor so it never clips the stands, rails or walls.
    const maxX = ar.walls ? ar.width / 2 - 1.0 : ar.width / 2 + 7.0;
    pos = [Math.max(origin[0] - maxX, Math.min(origin[0] + maxX, pos[0])), pos[1], pos[2]];
    if (isSlow(sim, vt)) fov -= 4;
    return {pos, target: mix(target, target, 1), fov, flash: rig.flash};
  };
};
