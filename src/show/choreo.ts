// Deterministic race choreography: every racer's position and animation layers as a pure
// function of sim time. Analytic motion (no physics) so shows are frame-exact and easy to direct.
import type {ClipWeight} from './assets';
import type {ShowConfig, ShowRacer} from './types';

export interface RacerState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  layers: ClipWeight[];
  phase: 'idle' | 'run' | 'jump' | 'roll' | 'recover';
}

export const HAMMER_ARM = 9; // pivot → head distance (m)
export const HAMMER_PIVOT_Y = 10.4;
const HIT_DUR = 1.46; // Roll clip length
const JUMP_DUR = 0.75;

export const laneX = (c: ShowConfig, lane: number) => (lane - (c.track.lanes + 1) / 2) * c.track.laneWidth;

// Distance covered after the gun with exponential acceleration: v = V(1 - e^{-t/tau}).
const dist = (r: ShowRacer, t: number) => (t <= 0 ? 0 : r.topSpeed * (t - r.tau * (1 - Math.exp(-t / r.tau))));
const vel = (r: ShowRacer, t: number) => (t <= 0 ? 0 : r.topSpeed * (1 - Math.exp(-t / r.tau)));

export const buildChoreo = (c: ShowConfig) => {
  const hits = c.events.filter((e) => e.type === 'hammer_hit');
  const scale = (r: ShowRacer) => r.scale ?? 1;

  // Position along the track, accounting for a hit (slow roll, then re-accelerate).
  const zAt = (r: ShowRacer, st: number) => {
    const t = st - c.gun - r.reaction;
    const hit = hits.find((h) => h.racer === r.id);
    if (!hit || st < hit.t) return dist(r, t);
    const th = hit.t - c.gun - r.reaction;
    const z0 = dist(r, th);
    const dt = st - hit.t;
    if (dt < HIT_DUR) return z0 + vel(r, th) * 0.35 * dt; // rolling, losing speed
    const zr = z0 + vel(r, th) * 0.35 * HIT_DUR;
    return zr + dist(r, dt - HIT_DUR); // back up to speed from (almost) standstill
  };
  const vAt = (r: ShowRacer, st: number) => (zAt(r, st + 0.02) - zAt(r, st - 0.02)) / 0.04;

  const state = (r: ShowRacer, st: number): RacerState => {
    const s = scale(r);
    const x0 = laneX(c, r.lane);
    const z = zAt(r, st);
    const v = Math.max(0, vAt(r, st));
    const run = st >= c.gun + r.reaction;
    const idleClip = r.idle ?? 'Idle_Loop';
    // Stride: clip time advances with distance (no foot sliding), scaled to body size.
    const strideLen = 3.6 * s; // metres per Sprint_Loop cycle at full speed
    const jogLen = 2.4 * s;
    const sprintT = (z / strideLen) * 0.667;
    const jogT = (z / jogLen) * 0.917;
    const runMix = Math.min(1, Math.max(0, (v - 2.5) / 3));
    let layers: ClipWeight[] = [];
    let phase: RacerState['phase'] = 'idle';
    let y = 0;
    let x = x0;
    if (!run) {
      layers = [{clip: idleClip, time: (st * 0.9 + r.lane * 0.37) % 2.5, weight: 1}];
    } else {
      phase = 'run';
      layers = [
        {clip: 'Sprint_Loop', time: sprintT % 0.667, weight: runMix},
        {clip: 'Jog_Fwd_Loop', time: jogT % 0.917, weight: 1 - runMix},
      ];
      // Hurdles: hop over each one with Jump_Start → Jump_Land.
      for (const hz of c.track.hurdles) {
        const zj = hz - 1.4 * s;
        const tStart = timeAtZ(r, zj);
        if (tStart !== null && st >= tStart && st < tStart + JUMP_DUR) {
          const u = (st - tStart) / JUMP_DUR;
          y = Math.sin(Math.PI * u) * 0.75 * Math.sqrt(s);
          phase = 'jump';
          layers = [
            {clip: 'Jump_Start', time: 0.35 + u * 0.4, weight: Math.max(0, 1 - u * 2)},
            {clip: 'Jump_Land', time: Math.max(0, u - 0.5) * 1.0, weight: Math.min(1, u * 2)},
          ];
        }
      }
      const hit = hits.find((h) => h.racer === r.id);
      if (hit && st >= hit.t) {
        const dt = st - hit.t;
        if (dt < HIT_DUR) {
          phase = 'roll';
          layers = [{clip: 'Roll', time: dt, weight: 1}];
          x = x0 + Math.sin((Math.min(1, dt / 0.6) * Math.PI) / 2) * 1.1; // shoved sideways
        } else {
          phase = 'recover';
          x = x0 + 1.1 * Math.max(0, 1 - (dt - HIT_DUR) / 1.5);
        }
      }
    }
    return {x, y, z, yaw: 0, speed: v, layers, phase};
  };

  // When does racer r reach z (ignoring hits)? Bisection on the monotonic distance curve.
  const timeAtZ = (r: ShowRacer, zTarget: number): number | null => {
    let lo = c.gun + r.reaction;
    let hi = lo + 60;
    if (zAt(r, hi) < zTarget) return null;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (zAt(r, mid) < zTarget) lo = mid;
      else hi = mid;
    }
    return hi;
  };

  // Hammer angle at sim time; phase chosen so the head crosses its target racer's lane at hitAt.
  const hammerAngle = (h: ShowConfig['track']['hammers'][number], st: number) => {
    const w = (2 * Math.PI) / h.period;
    let phase = 0;
    if (h.hitRacer && h.hitAt !== undefined) {
      const r = c.racers.find((x) => x.id === h.hitRacer)!;
      const target = Math.asin(Math.max(-1, Math.min(1, (laneX(c, r.lane) - h.pivotX) / HAMMER_ARM)));
      // amp*sin(w t + phase) = target angle, heading outward (cos > 0) at hitAt.
      phase = Math.asin(Math.max(-1, Math.min(1, target / h.amp))) - w * h.hitAt;
    }
    return h.amp * Math.sin(w * st + phase);
  };

  const leaders = (st: number) =>
    [...c.racers].sort((a, b) => zAt(b, st) - zAt(a, st)).map((r) => ({r, z: zAt(r, st)}));

  return {state, zAt, timeAtZ, hammerAngle, leaders};
};

export type Choreo = ReturnType<typeof buildChoreo>;

// Video time → sim time with an instant replay inserted (replay plays sim [from,to] slowly at `at`).
export const simTime = (c: ShowConfig, vt: number) => {
  const rp = c.replay;
  if (!rp) return {st: vt, replay: false};
  const len = (rp.to - rp.from) / rp.factor;
  if (vt < rp.at) return {st: vt, replay: false};
  if (vt < rp.at + len) return {st: rp.from + (vt - rp.at) * rp.factor, replay: true};
  return {st: rp.at + (vt - rp.at - len), replay: false};
};
