// A "sports show" episode: racers, track dressing, and a broadcast timeline. Plain JSON.
import type {BodyId, ClipId} from './assets';

export interface ShowRacer {
  id: string; // e.g. "r42"
  lane: number; // 1..lanes
  name: string;
  age: number;
  bib: string; // "42"
  body: BodyId;
  kind: 'kid' | 'teen' | 'adult' | 'senior' | 'cyborg';
  colors: {top: string; bottom: string; shoes?: string; hair?: string; accent?: string};
  scale?: number; // body height multiplier (kids < 1)
  headScale?: number; // bigger heads for kids
  topSpeed: number; // m/s
  tau: number; // acceleration time constant (s)
  reaction: number; // reaction time after the gun (s)
  idle?: ClipId;
  glasses?: boolean;
  tagline?: string; // lower-third personality line
}

export interface ShowEvent {
  t: number; // sim seconds
  type: 'hammer_hit' | 'hurdle_trip' | 'crowd' | 'gun';
  racer?: string;
}

export interface ShowShot {
  from: number; // video seconds
  kind: 'hook' | 'crane' | 'front' | 'side' | 'replay' | 'wide' | 'lineup';
  blend?: number; // seconds to blend in (0 = hard cut)
  focus?: string[]; // racer ids to frame
}

export interface ShowText {
  from: number;
  to: number;
  kind: 'hook' | 'tease' | 'popup' | 'cliff' | 'marks' | 'go' | 'replay' | 'lower' | 'next';
  text: string;
  sub?: string;
  racer?: string;
}

export interface ShowConfig {
  title: string;
  heat: string;
  duration: number; // video seconds
  fps?: number;
  gun: number; // sim time of the gun
  track: {
    lanes: number;
    laneWidth: number;
    length: number;
    laneColors: string[];
    hurdles: number[]; // z positions
    hammers: {z: number; pivotX: number; amp: number; period: number; hitRacer?: string; hitAt?: number}[];
    arches: number[];
  };
  sponsors: string[];
  racers: ShowRacer[];
  events: ShowEvent[];
  replay?: {at: number; from: number; to: number; factor: number}; // video "at"; sim [from,to]
  shots: ShowShot[];
  texts: ShowText[];
}
