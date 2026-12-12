// Simple animated "WHY" diagrams, drawn as SVG from the same simulation data. No words inside
// (icons and colour only), except the single "×5" tag on the domino diagram.
import React from 'react';
import {interpolate} from 'remotion';
import type {SimData} from './types';
import {INK} from './data';

const W = 780;
const H = 530; // fills the WHY card's 840 × 570 diagram area (scaled ×1.07)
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
/* eslint-disable @typescript-eslint/no-explicit-any */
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


// ---------------------------------------------------------------- generic diagrams (data from the sim)
type DiagData = Record<string, any>;
const posAt = (sim: SimData, i: number, st: number) => {
  const f = Math.max(0, Math.min(sim.frames - 1, Math.round(st * sim.hz)));
  const a = sim.bodies[i];
  return {x: a[f * 7], y: a[f * 7 + 1], qz: a[f * 7 + 5], qw: a[f * 7 + 6]};
};

// Strobe photo: positions at equal time steps, so spacing shows the speed (and equal heights = equal fall)
const Strobe: React.FC<{t: number; sim: SimData; d: DiagData}> = ({t, sim, d}) => {
  const times: number[] = [];
  for (let s = d.from; s <= d.to + 1e-9; s += d.step) times.push(s);
  const pts = d.bodies.map((b: number) => times.map((s) => posAt(sim, b, s)));
  const tips = d.tipOf ? times.map((s) => {
    const p = posAt(sim, d.tipOf.body, s);
    const ang = 2 * Math.atan2(p.qz, p.qw);
    return {x: d.tipOf.L * Math.cos(ang), y: d.tipOf.baseY + d.tipOf.L * Math.sin(ang)};
  }) : [];
  const all = [...pts.flat(), ...tips];
  const xs = all.map((p: {x: number}) => p.x);
  const ys = all.map((p: {y: number}) => p.y);
  const x0 = Math.min(...xs) - 0.1;
  const x1 = Math.max(...xs) + 0.1;
  const y0 = Math.min(d.ground ?? 0, ...ys) - 0.05;
  const y1 = Math.max(...ys) + 0.1;
  const k = Math.min((W - 80) / (x1 - x0 || 1), (H - 60) / (y1 - y0 || 1));
  // side-by-side drops: spread the columns sideways (only the heights carry the meaning)
  const kx = (x1 - x0) < 0.8 * (y1 - y0) ? Math.min((W - 160) / (x1 - x0 || 1), 2.6 * k) : k;
  const sx = (x: number) => 40 + (x - x0) * kx + ((W - 80) - (x1 - x0) * kx) / 2;
  const objs = (sim as unknown as {objects?: {size?: number[]}[]}).objects ?? [];
  const rad = (b: number) => Math.max(15, Math.min(34, (objs[b]?.size?.[0] ?? 0.05) * k));
  const sy = (y: number) => H - 30 - (y - y0) * k;
  const shown = Math.floor(clamp(t / 2.2) * times.length);
  const cols = ['#ffd23f', '#2ec4b6', '#ff6b6b'];
  return (
    <svg width={W} height={H}>
      <line x1={20} x2={W - 20} y1={sy(d.ground ?? 0)} y2={sy(d.ground ?? 0)} stroke="#c9cfe0" strokeWidth={4} />
      {d.guides && times.slice(0, shown).map((s, i) => <line key={`g${i}`} x1={20} x2={W - 20} y1={sy(pts[0][i].y)} y2={sy(pts[0][i].y)} stroke="#e4e7f0" strokeWidth={2} strokeDasharray="6 8" />)}
      {tips.slice(0, shown).map((p, i) => <circle key={`t${i}`} cx={sx(p.x)} cy={sy(p.y)} r={12} fill="#ff3c78" opacity={0.85} />)}
      {pts.map((arr: {x: number; y: number}[], b: number) => arr.slice(0, shown).map((p, i) => <circle key={`${b}-${i}`} cx={sx(p.x)} cy={sy(p.y)} r={rad(d.bodies[b])} fill={cols[b % cols.length]} stroke={INK} strokeWidth={2} opacity={0.35 + 0.65 * (i + 1) / Math.max(1, shown)} />))}
    </svg>
  );
};

const Bars: React.FC<{t: number; d: DiagData}> = ({t, d}) => {
  const max = Math.max(...d.bars.map((b: {value: number}) => b.value), d.line ?? 0) * 1.15;
  const bw = Math.min(230, (W - 120) / d.bars.length - 40);
  const sy = (v: number) => H - 50 - (v / max) * (H - 90);
  return (
    <svg width={W} height={H}>
      <line x1={30} x2={W - 30} y1={H - 50} y2={H - 50} stroke="#c9cfe0" strokeWidth={4} />
      {d.bars.map((b: {label: string; value: number; color: string}, i: number) => {
        const g = clamp((t - 0.2 - i * 0.35) / 0.8);
        const x = 80 + i * (bw + 50);
        return (
          <g key={i}>
            <rect x={x} y={sy(b.value * g)} width={bw} height={H - 50 - sy(b.value * g)} rx={12} fill={b.color} stroke={INK} strokeWidth={3} />
            {b.label && <text x={x + bw / 2} y={H - 10} textAnchor="middle" fontSize={42} fontFamily="Anton, Inter, sans-serif" fill={INK}>{b.label}</text>}
          </g>
        );
      })}
      {d.ref !== undefined && <line x1={40} x2={W - 40} y1={sy(d.ref)} y2={sy(d.ref)} stroke={INK} strokeWidth={4} strokeDasharray="10 8" opacity={clamp((t - 0.3) / 0.4)} />}
      {d.line !== undefined && (
        <g opacity={clamp((t - 1.2) / 0.4)}>
          <line x1={40} x2={W - 40} y1={sy(d.line)} y2={sy(d.line)} stroke="#ff3c78" strokeWidth={6} strokeDasharray="14 10" />
          <path d={`M${W - 70} ${sy(d.line) - 4} v-46 l34 12 l-34 12`} fill="#ff3c78" stroke="#ff3c78" strokeWidth={4} />
        </g>
      )}
    </svg>
  );
};

// Block on a slope: the weight line passing the downhill corner = tipping
const TipSlide: React.FC<{t: number; d: DiagData}> = ({t, d}) => {
  const deg = Math.min(d.tipDeg[0] + 4, (t / 2.4) * (d.tipDeg[0] + 4));
  const a = (deg * Math.PI) / 180;
  const ox = 120;
  const oy = H - 60;
  const s = 900;
  const b = d.blocks[0];
  const bw = b.w * s;
  const bh = b.h * s;
  const along = 300;
  const cx = ox + along * Math.cos(a);
  const cy = oy - along * Math.sin(a);
  const corner = {x: cx, y: cy};
  const comLocal = {x: bw / 2, y: bh / 2};
  const com = {x: corner.x + comLocal.x * Math.cos(a) - comLocal.y * Math.sin(a), y: corner.y - comLocal.x * Math.sin(a) - comLocal.y * Math.cos(a)};
  const tipping = com.x < corner.x;
  return (
    <svg width={W} height={H}>
      <line x1={ox} y1={oy} x2={ox + 640 * Math.cos(a)} y2={oy - 640 * Math.sin(a)} stroke="#b9b2ff" strokeWidth={14} strokeLinecap="round" />
      <g transform={`translate(${corner.x},${corner.y}) rotate(${-deg})`}>
        <rect x={0} y={-bh} width={bw} height={bh} fill={b.color} stroke={INK} strokeWidth={4} />
      </g>
      <circle cx={com.x} cy={com.y} r={11} fill={INK} />
      <line x1={com.x} y1={com.y} x2={com.x} y2={oy + 20} stroke={tipping ? '#ff3c78' : INK} strokeWidth={5} strokeDasharray="10 8" />
      <circle cx={corner.x} cy={corner.y} r={12} fill="none" stroke="#ff3c78" strokeWidth={5} />
      <path d={`M ${ox + 90} ${oy} A 90 90 0 0 0 ${ox + 90 * Math.cos(a)} ${oy - 90 * Math.sin(a)}`} stroke={INK} strokeWidth={4} fill="none" />
    </svg>
  );
};

// Harmonic stack: each arrow = how far a block sticks out past the one below (1/2, 1/4, 1/6 …)
const Harmonic: React.FC<{t: number; d: DiagData}> = ({t, d}) => {
  const n = d.blocks;
  const L = 200;
  const h = 46;
  let acc = 0;
  const right: number[] = [];
  for (let i = n; i >= 1; i--) {
    acc += (d.fraction * L) / (2 * i);
    right[i] = acc;
  }
  const edgeX = 330;
  const baseY = H - 70;
  const cols = ['#ffd23f', '#2ec4b6', '#ff6b6b', '#b388ff', '#7bd389', '#ff9f1c'];
  return (
    <svg width={W} height={H}>
      <rect x={20} y={baseY} width={edgeX - 20} height={60} fill="#6a5fd6" />
      <line x1={edgeX} x2={edgeX} y1={30} y2={H - 10} stroke="#ff3c78" strokeWidth={4} strokeDasharray="10 8" />
      {[...Array(n)].map((_, j) => {
        const i = n - j;
        const show = clamp((t - j * 0.3) / 0.25);
        const y = baseY - (j + 1) * h;
        return (
          <g key={i} opacity={show}>
            <rect x={edgeX + right[i] - L} y={y} width={L} height={h - 4} rx={4} fill={cols[j % cols.length]} stroke={INK} strokeWidth={3} />
            {(() => {
              const below = i === n ? 0 : right[i + 1];
              return <path d={`M ${edgeX + below} ${y + h - 2} V ${y + h + 6} M ${edgeX + below} ${y + h + 2} H ${edgeX + right[i]} M ${edgeX + right[i]} ${y + h - 2} V ${y + h + 6}`} stroke="#ff3c78" strokeWidth={4} />;
            })()}
          </g>
        );
      })}
      <circle cx={edgeX + right[1] - L / 2} cy={baseY - n * h + h / 2 - 2} r={8} fill={INK} opacity={clamp((t - 2) / 0.3)} />
    </svg>
  );
};

// Dome: the angle where gravity can no longer hold the ball on the curve
const Dome: React.FC<{t: number; d: DiagData}> = ({t, d}) => {
  const R = 300;
  const cx = 300;
  const cy = H - 50;
  const deg = Math.min(d.deg, (t / 2.2) * d.deg);
  const a = (deg * Math.PI) / 180;
  const px = cx + R * Math.sin(a);
  const py = cy - R * Math.cos(a);
  return (
    <svg width={W} height={H}>
      <path d={`M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy} Z`} fill="#bfe9ff" stroke={INK} strokeWidth={4} />
      <line x1={cx} y1={cy} x2={cx} y2={cy - R - 20} stroke={INK} strokeWidth={3} strokeDasharray="8 8" />
      <line x1={cx} y1={cy} x2={px} y2={py} stroke="#ff3c78" strokeWidth={5} />
      <path d={`M ${cx} ${cy - 90} A 90 90 0 0 1 ${cx + 90 * Math.sin(a)} ${cy - 90 * Math.cos(a)}`} stroke="#ff3c78" strokeWidth={5} fill="none" />
      <circle cx={px} cy={py - 18} r={18} fill="#ff6b6b" stroke={INK} strokeWidth={3} />
      <line x1={cx - R - 10} x2={cx + R + 120} y1={cy - (2 / 3) * R} y2={cy - (2 / 3) * R} stroke="#ffb703" strokeWidth={4} strokeDasharray="10 8" opacity={clamp((t - 2.2) / 0.4)} />
      <text x={cx + 120} y={cy - 110} fontSize={60} fontFamily="Anton, Inter, sans-serif" fill="#ff3c78" opacity={clamp((t - 2.0) / 0.4)}>
        {Math.round(d.deg)}°
      </text>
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
      {(() => {
        const d = (sim as unknown as {diagram?: DiagData}).diagram;
        if (!d) return null;
        if (type === 'strobe') return <Strobe t={t} sim={sim} d={d} />;
        if (type === 'bars') return <Bars t={t} d={d} />;
        if (type === 'tip-slide') return <TipSlide t={t} d={d} />;
        if (type === 'harmonic') return <Harmonic t={t} d={d} />;
        if (type === 'dome') return <Dome t={t} d={d} />;
        return null;
      })()}
    </div>
  );
};
