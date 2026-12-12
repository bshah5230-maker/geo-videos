// Shapes of the files written by tools/tournaments/simulate.mjs and beats.py.
export type V3 = [number, number, number];

export interface StaticPiece {
  kind: 'track' | 'wall' | 'stop' | 'rock';
  pos: V3;
  rot: [number, number, number, number];
  size: V3;
  surface?: string;
  hidden?: boolean;
  seed?: number;
  buried?: number;
}

export interface ActInfo {
  i: number;
  s0: number; // sim start
  raceStart: number;
  s1: number; // sim end
  v0: number; // video start
  v1: number; // video end
  slow: {s: number; e: number; kind: 'knockout' | 'photo_finish'; event: number | null};
  title: string;
  name: string;
  sub: string;
  theme: 'neon' | 'canyon' | 'ice' | 'boss' | string;
  gravity: number;
  surface: string;
  cutTo: number;
  ranking: {racer: number; progress: number; finished: {t: number; place: number} | null}[];
  arena: {
    origin: V3;
    fwd: V3;
    up: V3;
    q: [number, number, number, number];
    width: number;
    length: number;
    finishZ: number | null;
    walls: boolean;
    statics: StaticPiece[];
  };
}

export interface RacerInfo {
  idx: number;
  id: string;
  name: string;
  archetype: 'sprinter' | 'chibi' | 'walker' | 'buggy' | string;
  color: string;
  halfH: number;
  shape: 'capsule' | 'box';
  dims: number[];
}

export interface ObjectInfo {
  id: string;
  kind: 'hurdle' | 'pendulum' | 'bumper' | 'sweeper' | 'boss' | 'boulder' | string;
  act: number;
  dims: V3;
}

// Racer frame: x, y, z, yaw, state (0 wait/parked, 1 race, 2 down, 3 out, 4 done), speed, air
export type RacerFrame = [number, number, number, number, number, number, number];
// Object frame: x, y, z, qx, qy, qz, qw
export type ObjectFrame = [number, number, number, number, number, number, number];

export interface SimData {
  episode: string;
  simHz: number;
  recordHz: number;
  slowFactor: number;
  videoDuration: number;
  acts: ActInfo[];
  racers: RacerInfo[];
  objects: ObjectInfo[];
  frames: {racers: RacerFrame[][]; objects: ObjectFrame[][]};
}

export interface SimEvent {
  t: number; // sim time
  vt: number; // video time
  seed: number;
  type: string;
  racer?: number;
  act?: number;
  n?: number;
  by?: string;
  intensity?: number;
  reason?: string;
  place?: number;
  rank?: number;
  kind?: string;
  pos?: V3;
  survivors?: number[];
  stuck?: boolean;
  byFinishLine?: boolean;
}

export interface EventsData {
  episode: string;
  slowFactor: number;
  events: SimEvent[];
}

export interface BeatsData {
  tempo: number;
  beats: number[];
  bars: number[];
}

export type TournamentProps = {
  data: string; // folder under public/tournament/
  fps: number;
  durationSec: number;
  width?: number;
  height?: number;
  fx?: boolean; // post-processing on (default true)
};
