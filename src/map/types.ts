// A map story is plain JSON: the renderer turns it into a video.
// Frames are absolute frame numbers at the story's fps (default 30).
export type LonLat = [number, number];
export type Span = [number, number]; // [startFrame, endFrame]

export interface MapStyle {
  projection?: 'mercator' | 'naturalEarth' | 'equirect';
  background?: string; // ocean
  land?: string;
  coast?: string;
  river?: string;
  riverWidth?: number;
  lake?: string;
  border?: string;
  text?: string;
  accent?: string;
  font?: string;
}

export interface CameraKey {
  frame: number;
  center: LonLat;
  zoom: number; // 1 = whole bbox fits the screen
}

export interface MapPath {
  id: string;
  coords: LonLat[];
  draw: Span; // grows from start to end over this span
  fade?: Span; // fades out over this span
  color?: string;
  width?: number; // screen pixels
  dash?: number[]; // e.g. [12, 8]
  smooth?: boolean; // round off corners between waypoints
  glow?: boolean;
  label?: {text: string; at?: number; dx?: number; dy?: number}; // at = 0..1 along the line
}

export interface MapArea {
  id: string;
  keyframes: {frame: number; coords: LonLat[]}[]; // outlines morph between keyframes
  show: Span;
  fill?: string;
  stroke?: string;
  opacity?: number;
}

export interface MapMarker {
  id: string;
  at: LonLat;
  label?: string;
  show: Span;
  kind?: 'dot' | 'pulse' | 'star';
  color?: string;
  side?: 'left' | 'right' | 'top' | 'bottom';
}

export interface MapMover {
  id: string;
  path: LonLat[];
  move: Span;
  icon?: 'dot' | 'ship' | 'train';
  color?: string;
  trail?: boolean;
  label?: string;
}

export interface MapCounter {
  id: string;
  kind: 'distance' | 'number';
  show: Span;
  count: Span; // number climbs from 0/from to final value over this span
  // distance: great-circle distance a→b, with a dashed measuring line
  a?: LonLat;
  b?: LonLat;
  unit?: 'km' | 'mi';
  // number: plain counter in a screen corner
  from?: number;
  to?: number;
  prefix?: string;
  suffix?: string;
  label?: string;
  pos?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  decimals?: number;
  linear?: boolean; // number: count at a steady rate (default eases in/out)
  grouping?: boolean; // number: thousands separator (default true; false for years)
  round?: number; // distance: round the shown value to this step (default 10)
}

export interface Caption {
  text: string;
  sub?: string;
  show: Span;
  pos?: 'top' | 'bottom' | 'center' | 'lower-left';
  size?: 's' | 'm' | 'l' | 'xl';
  dim?: boolean; // darken the map behind (default true for centre captions)
}

export interface SourceCard {
  text: string;
  show: Span;
}

export type MapStoryProps = {
  data: string; // name of public/generated/<data>.json (built by tools/mapdata.mjs)
  bbox: [number, number, number, number];
  fps?: number;
  durationInFrames: number;
  width?: number;
  height?: number;
  style?: MapStyle;
  rivers?: {names: string[]; show?: Span /* visible window, fades at both ends */; color?: string; width?: number};
  hideAllRivers?: boolean;
  camera: CameraKey[];
  paths?: MapPath[];
  areas?: MapArea[];
  markers?: MapMarker[];
  movers?: MapMover[];
  counters?: MapCounter[];
  captions?: Caption[];
  sources?: SourceCard[];
  music?: {file: string; volume?: number}; // file in public/
};
