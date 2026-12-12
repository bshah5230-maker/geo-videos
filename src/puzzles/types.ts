// Shared types for "Predict the Physics" style puzzle episodes (engine side, no story content).

export type SimKind = 'roll-race' | 'track-race' | 'domino-grow';
export type SegKind = 'hook' | 'question' | 'choices' | 'pause' | 'reveal' | 'replay' | 'winner' | 'why' | 'score' | 'end';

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

export type TextKind = 'hook' | 'tag' | 'question' | 'pause' | 'slowmo' | 'replay' | 'winner' | 'winner2' | 'whyHead' | 'why' | 'score' | 'end' | 'next';

export interface TextCue {
  from: number;
  to: number;
  kind: TextKind;
  text: string;
}

export interface ChoiceCue {
  from: number;
  to: number;
  puzzle: string;
  items: Choice[];
  answer: string;
  revealAt: number | null; // when the right answer lights up
  compactAt: number; // cards shrink to letter badges from here
}

export interface Timeline {
  id: string;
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

export const countWords = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}?!#×+]/u.test(w)).length;
