// Loading + sampling helpers for puzzle episodes. Everything is a pure function of video time.
import {useEffect, useState} from 'react';
import * as THREE from 'three';
import {continueRender, delayRender, staticFile} from 'remotion';
import type {Segment, SimData, Timeline} from './types';

export interface EpisodeData {
  tl: Timeline;
  sims: Record<string, SimData>;
  beats: number[];
}

export const useEpisode = (id: string) => {
  const [d, setD] = useState<EpisodeData | null>(null);
  const [h] = useState(() => delayRender('puzzle episode data'));
  useEffect(() => {
    (async () => {
      const tl: Timeline = await (await fetch(staticFile(`puzzles/${id}/timeline.json`))).json();
      const sims: Record<string, SimData> = {};
      for (const p of [...tl.puzzles.map((x) => x.id), ...(tl.teaser ? [tl.teaser] : [])]) sims[p] = await (await fetch(staticFile(`puzzles/${id}/${p}.json`))).json();
      let beats: number[] = [];
      try {
        beats = (await (await fetch(staticFile(`puzzles/${id}/beats.json`))).json()).beats ?? [];
      } catch {
        beats = [];
      }
      setD({tl, sims, beats});
      continueRender(h);
    })();
  }, [id, h]);
  return d;
};

export const segmentAt = (tl: Timeline, vt: number): Segment =>
  tl.segments.find((s) => vt >= s.from && vt < s.to) ?? tl.segments[tl.segments.length - 1];

// Which puzzle scene and what sim time is on screen.
export const simAt = (tl: Timeline, vt: number): {puzzle: string; st: number} => {
  const m = tl.simMaps.find((x) => vt >= x.from && vt < x.to) ?? tl.simMaps[tl.simMaps.length - 1];
  const p = m.pts;
  if (vt <= p[0][0]) return {puzzle: m.puzzle, st: p[0][1]};
  for (let i = 1; i < p.length; i++) {
    if (vt <= p[i][0]) {
      const u = (vt - p[i - 1][0]) / Math.max(1e-6, p[i][0] - p[i - 1][0]);
      return {puzzle: m.puzzle, st: p[i - 1][1] + u * (p[i][1] - p[i - 1][1])};
    }
  }
  return {puzzle: m.puzzle, st: p[p.length - 1][1]};
};

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
// Pose of body i at sim time st (linear position, slerped rotation between recorded frames).
export const poseAt = (sim: SimData, i: number, st: number, pos: THREE.Vector3, quat: THREE.Quaternion) => {
  const f = Math.max(0, Math.min(sim.frames - 1, st * sim.hz));
  const a = Math.floor(f);
  const b = Math.min(sim.frames - 1, a + 1);
  const u = f - a;
  const A = sim.bodies[i];
  const ia = a * 7;
  const ib = b * 7;
  pos.set(A[ia] + (A[ib] - A[ia]) * u, A[ia + 1] + (A[ib + 1] - A[ia + 1]) * u, A[ia + 2] + (A[ib + 2] - A[ia + 2]) * u);
  qa.set(A[ia + 3], A[ia + 4], A[ia + 5], A[ia + 6]);
  qb.set(A[ib + 3], A[ib + 4], A[ib + 5], A[ib + 6]);
  quat.copy(qa).slerp(qb, u);
};

export const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

// Round colour badge with a letter (used as floating labels and painted lane marks).
export const badgeTex = (letter: string, color: string) =>
  canvasTex(256, 256, (g) => {
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(128, 128, 124, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.arc(128, 128, 108, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 150px "DejaVu Sans", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, 128, 138);
  });

export const DISPLAY = "'Anton', 'Inter', sans-serif";
export const UI = "'Inter', 'DejaVu Sans', sans-serif";
export const INK = '#14213d';
