import {geoEquirectangular, geoMercator, geoNaturalEarth1, GeoProjection} from 'd3-geo';
import {Easing, interpolate} from 'remotion';
import type {CameraKey, LonLat, MapStyle} from './types';

export const makeProjection = (
  bbox: [number, number, number, number],
  width: number,
  height: number,
  kind: MapStyle['projection'] = 'mercator',
): GeoProjection => {
  const p = kind === 'naturalEarth' ? geoNaturalEarth1() : kind === 'equirect' ? geoEquirectangular() : geoMercator();
  const [x0, y0, x1, y1] = bbox;
  // Fit to the bbox corners and edge midpoints (a MultiPoint has no winding to get wrong).
  const xm = (x0 + x1) / 2;
  const ym = (y0 + y1) / 2;
  const outline = {
    type: 'MultiPoint' as const,
    coordinates: [[x0, y0], [xm, y0], [x1, y0], [x1, ym], [x1, y1], [xm, y1], [x0, y1], [x0, ym]],
  };
  p.fitExtent([[0, 0], [width, height]], outline);
  p.clipExtent(null);
  return p;
};

export interface Cam {
  cx: number; // projected px of the screen centre
  cy: number;
  k: number; // zoom
}

const ease = Easing.inOut(Easing.cubic);

// Camera between keyframes: centre glides in projected space, zoom in log space.
export const cameraAt = (frame: number, keys: CameraKey[], proj: GeoProjection): Cam => {
  const sorted = [...keys].sort((a, b) => a.frame - b.frame);
  const pt = (k: CameraKey) => {
    const [x, y] = proj(k.center) as [number, number];
    return {cx: x, cy: y, k: k.zoom};
  };
  if (frame <= sorted[0].frame) return pt(sorted[0]);
  const last = sorted[sorted.length - 1];
  if (frame >= last.frame) return pt(last);
  let i = 0;
  while (sorted[i + 1].frame < frame) i++;
  const a = pt(sorted[i]);
  const b = pt(sorted[i + 1]);
  const t = ease((frame - sorted[i].frame) / (sorted[i + 1].frame - sorted[i].frame));
  return {
    cx: a.cx + (b.cx - a.cx) * t,
    cy: a.cy + (b.cy - a.cy) * t,
    k: Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * t),
  };
};

// Projected px → screen px under the camera.
export const toScreen = (x: number, y: number, cam: Cam, w: number, h: number): [number, number] => [
  w / 2 + (x - cam.cx) * cam.k,
  h / 2 + (y - cam.cy) * cam.k,
];

// Chaikin corner cutting: turns a few waypoints into a natural-looking river bend.
export const smoothLine = (pts: LonLat[], rounds = 3): LonLat[] => {
  let p = pts;
  for (let r = 0; r < rounds; r++) {
    const n: LonLat[] = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[i + 1];
      n.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    n.push(p[p.length - 1]);
    p = n;
  }
  return p;
};

// Polyline (screen px) cut to a fraction of its length: lets lines "draw on".
export const partialPolyline = (pts: [number, number][], t: number): [number, number][] => {
  if (t >= 1) return pts;
  if (t <= 0 || pts.length < 2) return pts.slice(0, 1);
  const seg: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    seg.push(d);
    total += d;
  }
  let left = total * t;
  const out: [number, number][] = [pts[0]];
  for (let i = 0; i < seg.length; i++) {
    if (left >= seg[i]) {
      out.push(pts[i + 1]);
      left -= seg[i];
    } else {
      const f = seg[i] === 0 ? 0 : left / seg[i];
      out.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]);
      break;
    }
  }
  return out;
};

export const pointAlong = (pts: [number, number][], t: number): [number, number] => {
  const p = partialPolyline(pts, Math.min(1, Math.max(0.0001, t)));
  return p[p.length - 1];
};

export const polyD = (pts: [number, number][]) =>
  pts.length ? 'M' + pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L') : '';

// Great-circle distance in km.
export const haversineKm = ([lon1, lat1]: LonLat, [lon2, lat2]: LonLat) => {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
};

// 0→1 over a span with soft edges; returns 0 outside.
export const fadeIn = (frame: number, [s, e]: [number, number], edge = 12) =>
  interpolate(frame, [s, s + edge, e - edge, e], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

export const progress = (frame: number, [s, e]: [number, number]) =>
  ease(interpolate(frame, [s, e], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}));

// d3 treats an anticlockwise ring as "everything except this shape". Story authors
// shouldn't have to care, so rings are turned clockwise before drawing.
export const clockwise = (ring: LonLat[]): LonLat[] => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[(i + 1) % ring.length];
    a += (x2 - x1) * (y2 + y1);
  }
  return a < 0 ? [...ring].reverse() : ring;
};
