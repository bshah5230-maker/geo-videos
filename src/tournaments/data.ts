// Loading and sampling pre-simulated tournament data. Pure functions of video time: no physics here.
import {useEffect, useState} from 'react';
import {continueRender, delayRender, staticFile} from 'remotion';
import type {ActInfo, BeatsData, EventsData, ObjectFrame, RacerFrame, SimData, V3} from './types';

export interface Loaded {
  sim: SimData;
  events: EventsData;
  beats: BeatsData;
  fall: Float32Array[]; // per racer, per recorded frame: 0 upright … 1 fallen (smoothed)
}

export const useTournamentData = (folder: string): Loaded | null => {
  const [data, setData] = useState<Loaded | null>(null);
  const [handle] = useState(() => delayRender(`tournament data ${folder}`, {timeoutInMilliseconds: 120000}));
  useEffect(() => {
    const get = (f: string) =>
      fetch(staticFile(`tournament/${folder}/${f}`)).then((r) => {
        if (!r.ok) throw new Error(`Missing public/tournament/${folder}/${f} — run npm run tournament first`);
        return r.json();
      });
    Promise.all([get('sim.json'), get('events.json'), get('beats.json')])
      .then(([sim, events, beats]: [SimData, EventsData, BeatsData]) => {
        setData({sim, events, beats, fall: fallCurves(sim)});
        continueRender(handle);
      })
      .catch((e) => {
        console.error(e);
        throw e;
      });
  }, [folder, handle]);
  return data;
};

// Smooth "down" state into a 0..1 curve so falls and get-ups animate instead of snapping.
const fallCurves = (sim: SimData) =>
  sim.racers.map((r) => {
    const n = sim.frames.racers.length;
    const out = new Float32Array(n);
    let v = 0;
    for (let i = 0; i < n; i++) {
      const down = sim.frames.racers[i][r.idx][4] === 2 ? 1 : 0;
      v += (down - v) * (down ? 0.35 : 0.18);
      out[i] = v;
    }
    return out;
  });

export const actAtVideo = (sim: SimData, vt: number): ActInfo =>
  sim.acts.find((a) => vt < a.v1) ?? sim.acts[sim.acts.length - 1];

// Video time → sim time, honouring each act's slow-motion window.
export const simTimeAt = (sim: SimData, vt: number): number => {
  const a = actAtVideo(sim, vt);
  const local = vt - a.v0;
  const before = a.slow.s - a.s0;
  const slowLen = (a.slow.e - a.slow.s) / sim.slowFactor;
  if (local < before) return a.s0 + local;
  if (local < before + slowLen) return a.slow.s + (local - before) * sim.slowFactor;
  return Math.min(a.s1 - 1e-4, a.slow.e + (local - before - slowLen));
};

export const isSlow = (sim: SimData, vt: number) => {
  const a = actAtVideo(sim, vt);
  const st = simTimeAt(sim, vt);
  return st >= a.slow.s && st <= a.slow.e ? a : null;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

export interface RacerPose {
  pos: V3;
  yaw: number;
  state: number;
  speed: number;
  air: boolean;
  fall: number;
}

// Interpolated sample between recorded frames (needed for slow motion).
export const sampleAt = (L: Loaded, st: number) => {
  const {sim} = L;
  const f = st * sim.recordHz - 1; // frame k is recorded after step (k+1)*REC_EVERY
  const n = sim.frames.racers.length;
  const i0 = Math.max(0, Math.min(n - 1, Math.floor(f)));
  const i1 = Math.min(n - 1, i0 + 1);
  const t = Math.max(0, Math.min(1, f - i0));
  const ra: RacerFrame[] = sim.frames.racers[i0];
  const rb: RacerFrame[] = sim.frames.racers[i1];
  const racers: RacerPose[] = ra.map((a, k) => {
    const b = rb[k];
    // Don't interpolate across teleports (act changes, respawns).
    const jump = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 3;
    const u = jump ? 0 : t;
    return {
      pos: [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)],
      yaw: lerpAngle(a[3], b[3], u),
      state: a[4],
      speed: lerp(a[5], b[5], u),
      air: !!a[6],
      fall: lerp(L.fall[k][i0], L.fall[k][i1], u),
    };
  });
  const oa: ObjectFrame[] = sim.frames.objects[i0];
  const ob: ObjectFrame[] = sim.frames.objects[i1];
  const objects = oa.map((a, k) => {
    const b = ob[k];
    const jump = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 5;
    const u = jump ? 0 : t;
    // nlerp is fine between 60 Hz samples
    let q = [lerp(a[3], b[3], u), lerp(a[4], b[4], u), lerp(a[5], b[5], u), lerp(a[6], b[6], u)];
    if (a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0) q = [lerp(a[3], -b[3], u), lerp(a[4], -b[4], u), lerp(a[5], -b[5], u), lerp(a[6], -b[6], u)];
    const m = Math.hypot(...q) || 1;
    return {pos: [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)] as V3, quat: q.map((c) => c / m) as [number, number, number, number]};
  });
  return {racers, objects, frameIndex: i0};
};

// Who leads at sim time st (from lead events), and how many are still in.
export const leaderAt = (L: Loaded, st: number): number | null => {
  let who: number | null = null;
  for (const e of L.events.events) {
    if (e.t > st) break;
    if (e.type === 'lead') who = e.racer ?? null;
    if (e.type === 'act_start') who = null;
  }
  return who;
};

export const survivorsAt = (L: Loaded, vt: number) => {
  let n = L.sim.racers.length;
  for (const e of L.events.events) if (e.type === 'eliminated' && e.vt <= vt) n--;
  return n;
};

export const nearestBeat = (beats: number[], t: number, within = 0.3) => {
  let best = t;
  let d = within;
  for (const b of beats) {
    if (Math.abs(b - t) < d) {
      d = Math.abs(b - t);
      best = b;
    }
  }
  return best;
};
