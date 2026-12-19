// Shared types for "Predict the Physics" style puzzle episodes (engine side, no story content).

export type SimKind = 'roll-race' | 'track-race' | 'domino-grow' | 'drop-pair' | 'drop-launch' | 'drop-heights' | 'stack-bounce' | 'tilt-ramp' | 'loop-heights' | 'harmonic-stack' | 'dome-slide' | 'hinged-board';
export type SegKind = 'hook' | 'promise' | 'halfway' | 'question' | 'choices' | 'pause' | 'reveal' | 'replay' | 'realtime' | 'winner' | 'why' | 'score' | 'end' | 'endcard' | 'loopback' | 'face';

export interface Choice {
  key: string;
  label: string;
  color?: string;
}

export interface Segment {
  from: number;
  to: number;
  kind: SegKind;
  puzzle: string | null; // which 3D scene is on screen
  index: number; // puzzle number (1-based), 0 for hook/end
}

// Piecewise-linear video time → sim time for one stretch of video.
export interface SimMap {
  from: number;
  to: number;
  puzzle: string;
  pts: [number, number][]; // [vt, st]
}

export type TextKind = 'premise' | 'hook' | 'promise' | 'halfway' | 'scorecard' | 'comment' | 'tease' | 'why-real' | 'tag' | 'question' | 'pause' | 'slowmo' | 'replay' | 'winner' | 'winner2' | 'whyHead' | 'why' | 'score' | 'end' | 'next';

export interface TextCue {
  from: number;
  to: number;
  kind: TextKind;
  text: string;
  pop?: boolean; // full strength from its first frame (no fade-in)
  center?: boolean; // big challenge in the middle of the screen (loop Shorts)
}

export interface ChoiceCue {
  place?: 'mid'; // loop Shorts: big answer pills mid-screen instead of the bottom row
  step?: number; // seconds between answer pills popping in
  from: number;
  to: number;
  puzzle: string;
  items: Choice[];
  answer: string;
  revealAt: number | null; // when the right answer lights up
  compactAt: number; // cards shrink to letter badges from here
}

export interface Studio {
  name: string;
  top: string; // backdrop colour high up
  horizon: string; // backdrop colour at the horizon (also the fog colour)
  floor: string;
}

export interface Act {
  from: string; // first puzzle id of this act
  name: string;
  key: string; // key light colour
  rim: string; // coloured back/rim light
  accent: string; // UI accent (chip ring, WHY card bar)
  tint: string; // backdrop tint mixed into the studio colours
}

export interface Timeline {
  id: string;
  studio: Studio;
  acts?: Act[];
  teaser?: string; // Shorts: next puzzle shown (set-up only) under the closing cliffhanger
  fps: number;
  duration: number;
  segments: Segment[];
  simMaps: SimMap[];
  texts: TextCue[];
  choices: ChoiceCue[];
  countdown: {t: number; n: number}[];
  diagrams: {from: number; to: number; puzzle: string; type: string}[];
  checks: {t: number; puzzle: string}[];
  coins: {t: number; score: number}[];
  chips: {from: number; to: number; text: string}[];
  sfx: {t: number; type: string; gain?: number}[];
  puzzles: {id: string; sim: SimKind; answer: string; colors: Record<string, string>}[];
  maxWords?: number;
}

// Per-puzzle recorded simulation (written by tools/puzzles/simulate.mjs).
export interface SimData {
  sim: SimKind;
  hz: number;
  frames: number;
  geometry: Record<string, unknown>;
  objects: Record<string, unknown>[];
  bodies: number[][];
  events: {t: number; type: string; key?: string; index?: number; size?: number; pos?: [number, number, number]; place?: number}[];
  palette?: string[];
}

// Words drawn inside each WHY diagram (counted in the 8-word limit).
export const DIAGRAM_WORDS: Record<string, number> = {'energy-split': 2, 'track-profiles': 0, 'domino-energy': 1, strobe: 0, bars: 0, 'tip-slide': 0, harmonic: 0, dome: 1};

export const countWords = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}?!#×+]/u.test(w)).length;
