// Simple animated "WHY" diagrams, drawn as SVG from the same simulation data. No words inside
// (icons and colour only), except the single "×5" tag on the domino diagram.
import React from 'react';
import {interpolate} from 'remotion';
import type {SimData} from './types';
import {INK} from './data';

const W = 780;
const H = 430;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

// Arrow → (moving) and curled arrow ↻ (spinning) icons for the legend.
const MoveIcon: React.FC<{x: number; y: number; c: string}> = ({x, y, c}) => (
  <g transform={`translate(${x},${y})`}>
    <path d="M-22 0 H16" stroke={c} strokeWidth={8} strokeLinecap="round" />
    <path d="M6 -12 L20 0 L6 12" stroke={c} strokeWidth={8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </g>
);
const SpinIcon: React.FC<{x: number; y: number; c: string}> = ({x, y, c}) => (
  <g transform={`translate(${x},${y})`}>
    <path d="M14 -12 A18 18 0 1 0 18 6" stroke={c} strokeWidth={7} fill="none" strokeLinecap="round" />
    <path d="M6 -20 L16 -11 L5 -3" stroke={c} strokeWidth={7} fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </g>
);

// 1. Where the energy goes: moving vs spinning share for each shape (rolling without slipping)
const EnergySplit: React.FC<{t: number; colors: Record<string, string>}> = ({t, colors}) => {
  const rows = [
    {key: 'A', k: 2 / 5, shape: 'ball'},
    {key: 'B', k: 1 / 2, shape: 'cyl'},
    {key: 'C', k: 1, shape: 'ring'},
  ];
  const MOVE = '#22b462';
  const SPIN = '#ff8a3d';
  return (
    <svg width={W} height={H}>
      {rows.map((r, i) => {
        const y = 70 + i * 120;
        const grow = clamp((t - 0.3 - i * 0.35) / 0.9);
        const move = 1 / (1 + r.k); // share of kinetic energy in moving
        const bw = 520;
        const c = colors[r.key];
        return (
          <g key={r.key} opacity={clamp((t - i * 0.35) / 0.3)}>
            <g transform={`translate(70,${y})`}>
              {r.shape === 'ball' && <circle r={40} fill={c} />}
              {r.shape === 'cyl' && <rect x={-30} y={-42} width={60} height={84} rx={10} fill={c} />}
              {r.shape === 'ring' && <circle r={36} fill="none" stroke={c} strokeWidth={10} />}
              <text y={14} textAnchor="middle" fontSize={40} fontWeight={900} fill={r.shape === 'ring' ? c : '#fff'} fontFamily="Inter, sans-serif">
                {r.key}
              </text>
            </g>
            <rect x={150} y={y - 30} width={bw} height={60} rx={14} fill="#eef1f5" />
            <rect x={150} y={y - 30} width={bw * move * grow} height={60} rx={14} fill={MOVE} />
            <rect x={150 + bw * move * grow} y={y - 30} width={bw * (1 - move) * grow} height={60} rx={14} fill={SPIN} />
            <line x1={150 + bw * move} y1={y - 38} x2={150 + bw * move} y2={y + 38} stroke={INK} strokeWidth={3} strokeDasharray="6 6" opacity={grow} />
          </g>
        );
      })}
      <MoveIcon x={190} y={410} c="#22b462" />
      <text x={222} y={424} fontSize={40} fontFamily="Anton, Inter, sans-serif" fill="#22b462">MOVING</text>
      <SpinIcon x={470} y={410} c="#ff8a3d" />
      <text x={504} y={424} fontSize={40} fontFamily="Anton, Inter, sans-serif" fill="#ff8a3d">SPINNING</text>
    </svg>
  );
};

// 2. The three track profiles with the real simulated balls replaying slowly
const TrackProfiles: React.FC<{t: number; sim: SimData; colors: Record<string, string>}> = ({t, sim, colors}) => {
  const g = sim.geometry as {tracks: {key: string; pts: [number, number][]; start: number}[]; Lz: number; H: number};
  const zMin = -0.15;
  const zMax = g.Lz + 0.25;
  const sx = (z: number) => 40 + ((z - zMin) / (zMax - zMin)) * (W - 80);
  const sy = (y: number) => H - 40 - (y / (g.H + 0.15)) * (H - 80);
  const loop = 1.55; // sim seconds per loop, played at 0.45x
  const st = ((t * 0.45) % (loop + 0.5)) - 0.25;
  return (
    <svg width={W} height={H}>
      <line x1={sx(g.Lz)} y1={20} x2={sx(g.Lz)} y2={H - 30} stroke={INK} strokeWidth={4} strokeDasharray="10 8" />
      {g.tracks.map((tr, i) => {
        const pts = tr.pts.filter(([z]) => z <= g.Lz + 0.2);
        const d = pts.map(([z, y], k) => `${k ? 'L' : 'M'}${sx(z).toFixed(1)} ${sy(y).toFixed(1)}`).join(' ');
        const f = Math.max(0, Math.min(sim.frames - 1, Math.round(Math.max(0, st) * sim.hz)));
        const z = sim.bodies[i][f * 7 + 2];
        const y = sim.bodies[i][f * 7 + 1];
        return (
          <g key={tr.key}>
            <path d={d} stroke={colors[tr.key]} strokeWidth={10} fill="none" strokeLinecap="round" opacity={clamp((t - i * 0.25) / 0.4)} />
            <circle cx={sx(z)} cy={sy(y)} r={17} fill={colors[tr.key]} stroke="#fff" strokeWidth={4} />
          </g>
        );
      })}
    </svg>
  );
};

// 3. Domino sizes to scale, appearing one by one; energy jumps ×5 at every step
const DominoEnergy: React.FC<{t: number; sim: SimData; palette: string[]}> = ({t, sim, palette}) => {
  const dims = (sim.geometry as {dims: {h: number; t: number}[]}).dims;
  const maxH = dims[dims.length - 1].h;
  const scale = (H - 70) / maxH;
  let x = 30;
  const boxes = dims.map((d, i) => {
    const w = Math.max(2, d.t * scale * 1.6);
    const b = {x, w, h: Math.max(2, d.h * scale), c: palette[i % palette.length]};
    x += w + Math.max(6, d.h * scale * 0.22);
    return b;
  });
  const sx = (W - 40) / x;
  const k = boxes.length - 4; // put the ×5 tag on a mid-size step
  return (
    <svg width={W} height={H}>
      <line x1={10} y1={H - 30} x2={W - 10} y2={H - 30} stroke="#cfd6de" strokeWidth={4} />
      {boxes.map((b, i) => {
        const show = clamp((t - 0.1 - i * 0.07) / 0.2);
        return <rect key={i} x={30 + (b.x - 30) * sx} y={H - 30 - b.h * show} width={b.w * sx} height={b.h * show} rx={2} fill={b.c} />;
      })}
      {(() => {
        const a = boxes[k];
        const b = boxes[k + 1];
        const o = clamp((t - 1.2) / 0.4);
        const x1 = 30 + (a.x - 30) * sx + (a.w * sx) / 2;
        const x2 = 30 + (b.x - 30) * sx + (b.w * sx) / 2;
        const y = H - 30 - b.h - 40;
        return (
          <g opacity={o}>
            <path d={`M${x1} ${H - 30 - a.h - 14} Q ${(x1 + x2) / 2} ${y - 50} ${x2} ${H - 30 - b.h - 14}`} stroke={INK} strokeWidth={5} fill="none" />
            <path d={`M${x2 - 14} ${H - 30 - b.h - 30} L${x2} ${H - 30 - b.h - 12} L${x2 + 10} ${H - 30 - b.h - 32}`} stroke={INK} strokeWidth={5} fill="none" strokeLinejoin="round" />
            <text x={(x1 + x2) / 2} y={y - 50} textAnchor="middle" fontSize={64} fontFamily="Anton, Inter, sans-serif" fill="#ff3c78">
              ×5
            </text>
          </g>
        );
      })()}
    </svg>
  );
};

export const Diagram: React.FC<{type: string; t: number; sim: SimData; colors: Record<string, string>; palette: string[]}> = ({type, t, sim, colors, palette}) => {
  const o = interpolate(t, [0, 0.35], [0, 1], {extrapolateRight: 'clamp'});
  return (
    <div style={{opacity: o}}>
      {type === 'energy-split' && <EnergySplit t={t} colors={colors} />}
      {type === 'track-profiles' && <TrackProfiles t={t} sim={sim} colors={colors} />}
      {type === 'domino-energy' && <DominoEnergy t={t} sim={sim} palette={palette} />}
    </div>
  );
};
