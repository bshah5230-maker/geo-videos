// Ramp races: identical metal lanes, racers released together by the host's lever, real-time race, slow-motion
// replay with glowing trails, and simple broadcast-style overlays. Every racer moves by its equation of motion
// (rolling: a = g·sinθ/(1+k); sliding: a = g·(sinθ − μ·cosθ)), checked against the simulator before rendering.
// Everything specific to an episode (racers, words, cameras, host poses) arrives as props.
import React, {useMemo} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {HostPilot, type HostConfig} from '../puzzles/HostPilot';
import {CinematicChamber, CineEnv, CineLights, type CineLook} from '../puzzles/CinematicChamber';
import {Fx} from '../show/Show';
import {DISPLAY} from '../puzzles/data';

type V3 = [number, number, number];
export type RacerLook = 'iron' | 'glass' | 'seamed' | 'wood' | 'wheel' | 'steelpipe' | 'tyre' | 'ice';
export type Racer = {
  key: string; // also the chip letter (A, B, C)
  lane: number;
  look: RacerLook;
  r: number; // rolling radius (half size for a cube)
  w?: number; // width along the lane's cross direction (cylinders, hoops, wheels)
  a: number; // acceleration along the slope (m/s²), from its equation of motion
  flatDecel?: number; // deceleration on the flat run-out (m/s²)
  trail: string; // trail colour (= its chip colour)
};
export type Lane = {z: number; addAt?: number}; // a lane can slide in at video time addAt
export type Shot = {t: number; pos: V3; target: V3; fov: number; cut?: boolean; follow?: string}; // follow: pos/target x and y are offsets from that racer (z stays absolute)
export type TimeMap = {vt: number; st: number; speed: number}[]; // from video time vt on, sim time runs at `speed`
export type Card = {
  from: number;
  to: number;
  kind: 'question' | 'chips' | 'count' | 'label' | 'winner' | 'why' | 'score' | 'next' | 'bracket' | 'tag';
  text?: string;
  items?: {key: string; label: string; color: string}[];
  rows?: string[][]; // bracket rows: [left, right, winner?]
  at?: 'top' | 'bottom' | 'left' | 'right';
};
export type RaceProps = {
  w: number;
  h: number;
  seconds: number;
  fps?: number;
  look: CineLook;
  ramp: {len: number; angle: number; laneW: number; runout: number; lanes: Lane[]; metal?: string; gate?: number}; // gate: distance down the slope where every racer rests (fronts aligned)
  release: number; // sim time of the release
  racers: Racer[];
  time?: TimeMap;
  trails?: {from: number; to: number; tail?: number}[]; // video-time windows where trails are drawn (tail: only the last `tail` sim seconds)
  host?: HostConfig;
  shots: Shot[];
  cards: Card[];
  ruler?: {x: number; z: number};
  extras?: {kind: 'podium' | 'trophy'; pos: V3; s?: number; from?: number}[]; // ceremony set pieces
  placed?: {key: string; from: number; pos: V3}[]; // a racer shown at a fixed spot (e.g. on the podium) from video time `from`
};

// ---------------------------------------------------------------- motion (pure functions of sim time)
export const rampGeo = (ramp: RaceProps['ramp']) => {
  const th = (ramp.angle * Math.PI) / 180;
  return {th, H: ramp.len * Math.sin(th), xEnd: ramp.len * Math.cos(th), boxX: ramp.len * Math.cos(th) + ramp.runout};
};
export const racerAt = (rc: Racer, ramp: RaceProps['ramp'], release: number, st: number) => {
  const {th, H, xEnd, boxX} = rampGeo(ramp);
  const tau = Math.max(0, st - release);
  const tFront = Math.sqrt((2 * (ramp.len - (ramp.gate ?? rc.r))) / rc.a); // front edge crosses the finish line
  const lift = rc.r; // centre above the surface
  // every racer rests against the same gate, so all FRONTS start level; the finish is the front crossing the line
  const s0 = (ramp.gate ?? rc.r) - rc.r;
  const tRampC = Math.sqrt((2 * (ramp.len - s0)) / rc.a); // centre's contact point reaches the foot of the slope
  let s: number;
  let pos: THREE.Vector3;
  let tilt = -th;
  if (tau <= tRampC) {
    s = s0 + 0.5 * rc.a * tau * tau;
    pos = new THREE.Vector3(s * Math.cos(th) + Math.sin(th) * lift, H - s * Math.sin(th) + Math.cos(th) * lift, 0);
  } else {
    const v = rc.a * tRampC;
    const d = rc.flatDecel ?? 0;
    const tf = tau - tRampC;
    let x = d > 0 ? v * Math.min(tf, v / d) - 0.5 * d * Math.min(tf, v / d) ** 2 : v * tf;
    const stop = boxX - 0.18 - rc.r; // the padded catch box stops it
    x = Math.min(x, stop - xEnd);
    s = ramp.len + x;
    pos = new THREE.Vector3(xEnd + x, lift, 0);
    tilt = 0;
  }
  const lane = ramp.lanes[rc.lane];
  pos.z = lane?.z ?? 0;
  return {pos, s, roll: rc.look === 'ice' ? 0 : -s / rc.r, tilt, finish: release + tFront};
};
const simTime = (map: TimeMap | undefined, vt: number) => {
  if (!map?.length) return vt;
  let i = 0;
  while (i < map.length - 1 && map[i + 1].vt <= vt) i++;
  const m = map[i];
  return m.st + (vt - m.vt) * m.speed;
};
const ease = (u: number) => u * u * (3 - 2 * u);
const camAt = (shots: Shot[], vt: number, followP: (key: string, vt: number) => [number, number] = () => [0, 0]) => {
  let i = 0;
  while (i < shots.length - 1 && shots[i + 1].t <= vt) i++;
  const resolve = (sh: Shot) => {
    const [dx, dy] = sh.follow ? followP(sh.follow, vt) : [0, 0];
    return {pos: [sh.pos[0] + dx, sh.pos[1] + dy, sh.pos[2]] as V3, target: [sh.target[0] + dx, sh.target[1] + dy, sh.target[2]] as V3};
  };
  const a = shots[i];
  const b = shots[i + 1];
  const A = resolve(a);
  if (!b || b.cut) return {pos: new THREE.Vector3(...A.pos), target: new THREE.Vector3(...A.target), fov: a.fov};
  const B = resolve(b);
  const u = ease(Math.max(0, Math.min(1, (vt - a.t) / (b.t - a.t))));
  const L = (p: V3, q: V3) => new THREE.Vector3(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u);
  return {pos: L(A.pos, B.pos), target: L(A.target, B.target), fov: a.fov + (b.fov - a.fov) * u};
};

const Cam: React.FC<{c: {pos: THREE.Vector3; target: THREE.Vector3; fov: number}}> = ({c}) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  camera.position.copy(c.pos);
  camera.fov = c.fov;
  camera.near = 0.02;
  camera.far = 300;
  camera.lookAt(c.target);
  camera.updateProjectionMatrix();
  return null;
};

// ---------------------------------------------------------------- racer models (plain, generic objects)
const tex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
const RacerModel: React.FC<{rc: Racer}> = ({rc}) => {
  const m = useMemo(() => {
    const r = rc.r;
    const w = rc.w ?? r * 2;
    switch (rc.look) {
      case 'iron':
        return <mesh castShadow><sphereGeometry args={[r, 48, 32]} /><meshStandardMaterial color="#4a5058" roughness={0.38} metalness={0.6} envMapIntensity={1.4} /></mesh>;
      case 'glass':
        return (
          <group>
            <mesh castShadow><sphereGeometry args={[r, 40, 28]} /><meshPhysicalMaterial color="#2f7bff" roughness={0.06} clearcoat={1} transparent opacity={0.82} emissive="#1a3fa0" emissiveIntensity={0.2} /></mesh>
            <mesh rotation={[0.6, 0, 0.3]}><torusGeometry args={[r * 0.55, r * 0.2, 10, 32]} /><meshStandardMaterial color="#ffffff" roughness={0.3} emissive="#ffffff" emissiveIntensity={0.15} /></mesh>
          </group>
        );
      case 'seamed': {
        const t = tex(512, 256, (g) => {
          g.fillStyle = '#e46b25';
          g.fillRect(0, 0, 512, 256);
          g.strokeStyle = '#1b1210';
          g.lineWidth = 7;
          g.beginPath();
          g.moveTo(0, 128);
          g.lineTo(512, 128);
          for (const x of [128, 384]) { g.moveTo(x, 0); g.lineTo(x, 256); }
          g.stroke();
          g.beginPath();
          g.ellipse(0, 128, 70, 128, 0, -Math.PI / 2, Math.PI / 2);
          g.ellipse(256, 128, 70, 128, 0, Math.PI / 2, Math.PI * 1.5);
          g.ellipse(512, 128, 70, 128, 0, Math.PI / 2, Math.PI * 1.5);
          g.stroke();
        });
        return <mesh castShadow><sphereGeometry args={[r, 48, 32]} /><meshStandardMaterial map={t} roughness={0.7} /></mesh>;
      }
      case 'wood':
        return (
          <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[r, r, w, 32]} />
            <meshStandardMaterial color="#d8a463" roughness={0.6} />
          </mesh>
        );
      case 'wheel':
        return (
          <group rotation={[Math.PI / 2, 0, 0]}>
            <mesh castShadow><cylinderGeometry args={[r, r, w, 48, 1, true]} /><meshStandardMaterial color="#c47f2a" roughness={0.75} side={THREE.DoubleSide} /></mesh>
            {[1, -1].map((s) => (
              <mesh key={s} position={[0, (s * w) / 2, 0]} rotation={[(s * -Math.PI) / 2, 0, 0]}><circleGeometry args={[r, 48]} /><meshStandardMaterial color="#f3c84b" roughness={0.6} /></mesh>
            ))}
            {/* a wedge mark so the roll reads */}
            <mesh position={[r * 0.55, w / 2 + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[r * 0.12, 20]} /><meshStandardMaterial color="#e0a92e" roughness={0.6} /></mesh>
          </group>
        );
      case 'steelpipe':
        return (
          <group rotation={[Math.PI / 2, 0, 0]}>
            <mesh castShadow><cylinderGeometry args={[r, r, w, 40, 1, true]} /><meshStandardMaterial color="#b9c3cc" roughness={0.3} metalness={0.9} side={THREE.FrontSide} /></mesh>
            <mesh><cylinderGeometry args={[r * 0.93, r * 0.93, w * 0.999, 40, 1, true]} /><meshStandardMaterial color="#3a4048" roughness={0.6} metalness={0.6} side={THREE.BackSide} /></mesh>
            {/* a painted stripe shows the roll */}
            <mesh position={[0, w * 0.3, 0]}><cylinderGeometry args={[r * 1.004, r * 1.004, w * 0.06, 40, 1, true]} /><meshStandardMaterial color="#ff8a3d" roughness={0.5} /></mesh>
          </group>
        );
      case 'tyre':
        return (
          <group>
            <mesh castShadow><torusGeometry args={[r - w / 2, w / 2, 16, 72]} /><meshStandardMaterial color="#15171a" roughness={0.85} /></mesh>
            <mesh><torusGeometry args={[r - w * 1.05, w * 0.16, 10, 72]} /><meshStandardMaterial color="#d8dee6" roughness={0.3} metalness={0.8} /></mesh>
            {/* spokes-free hoop: one coloured valve dot shows the roll */}
            <mesh position={[0, r - w * 1.05, 0]}><sphereGeometry args={[w * 0.35, 12, 10]} /><meshStandardMaterial color="#ffd23f" roughness={0.4} /></mesh>
          </group>
        );
      case 'ice':
      default: {
        const s = r * 2;
        return (
          <mesh castShadow>
            <boxGeometry args={[s, s, s]} />
            <meshPhysicalMaterial color="#d9f4ff" roughness={0.12} clearcoat={1} transparent opacity={0.72} emissive="#6fd3ff" emissiveIntensity={0.12} />
          </mesh>
        );
      }
    }
  }, [rc]);
  return m;
};

// ---------------------------------------------------------------- the set: twin (or triple) metal lanes
const Lanes: React.FC<{ramp: RaceProps['ramp']; vt: number; st: number; release: number; finishColor: string}> = ({ramp, vt, st, release, finishColor}) => {
  const {th, H, xEnd, boxX} = rampGeo(ramp);
  const metal = ramp.metal ?? '#c7d0da';
  const lw = ramp.laneW;
  const gateOpen = Math.max(0, Math.min(1, (st - release) / 0.12));
  return (
    <group>
      {ramp.lanes.map((ln, i) => {
        const slide = ln.addAt === undefined ? 0 : 1 - ease(Math.max(0, Math.min(1, (vt - ln.addAt) / 0.9)));
        if (ln.addAt !== undefined && vt < ln.addAt) return null;
        return (
          <group key={i} position={[0, 0, ln.z + slide * 3]}>
            {/* sloped deck */}
            <group position={[xEnd / 2, H / 2, 0]} rotation={[0, 0, -th]}>
              <mesh receiveShadow castShadow position={[0, -0.03, 0]}>
                <boxGeometry args={[ramp.len, 0.06, lw]} />
                <meshStandardMaterial color={metal} roughness={0.34} metalness={0.55} envMapIntensity={1.2} />
              </mesh>
              {[1, -1].map((s) => (
                <mesh key={s} position={[0, 0.03, (s * (lw + 0.04)) / 2]} castShadow>
                  <boxGeometry args={[ramp.len, 0.08, 0.04]} />
                  <meshStandardMaterial color="#2a3340" roughness={0.5} metalness={0.6} />
                </mesh>
              ))}
            </group>
            {/* support frame */}
            {[0.08, 0.45, 0.8].flatMap((f) =>
              [1, -1].map((sd) => (
                <mesh key={`${f}${sd}`} position={[xEnd * f, (H * (1 - f)) / 2 - 0.03, (sd * lw) / 2 - sd * 0.04]} castShadow>
                  <boxGeometry args={[0.04, Math.max(0.02, H * (1 - f) - 0.06), 0.04]} />
                  <meshStandardMaterial color="#3a4452" roughness={0.5} metalness={0.6} />
                </mesh>
              )),
            )}
            {/* flat run-out, same metal */}
            <mesh position={[(xEnd + boxX) / 2, -0.03, 0]} receiveShadow>
              <boxGeometry args={[boxX - xEnd, 0.06, lw]} />
              <meshStandardMaterial color={metal} roughness={0.34} metalness={0.55} envMapIntensity={1.2} />
            </mesh>
            {[1, -1].map((s) => (
              <mesh key={s} position={[(xEnd + boxX) / 2, 0.03, (s * (lw + 0.04)) / 2]}>
                <boxGeometry args={[boxX - xEnd, 0.08, 0.04]} />
                <meshStandardMaterial color="#2a3340" roughness={0.5} metalness={0.6} />
              </mesh>
            ))}
            {/* start gate: a flap that drops when the lever is pulled */}
            <group position={[(ramp.gate ?? 0.05) * Math.cos(th) + 0.015 * Math.sin(th), H - (ramp.gate ?? 0.05) * Math.sin(th), 0]} rotation={[0, 0, -th]}>
              <group position={[0, -gateOpen * 0.11, 0]} scale={[1, Math.max(0.001, 1 - gateOpen), 1]}>
                <mesh position={[0.015, 0.05, 0]} castShadow>
                  <boxGeometry args={[0.03, 0.1, lw * 0.96]} />
                  <meshStandardMaterial color="#ffb02e" roughness={0.45} emissive="#ffb02e" emissiveIntensity={0.25} />
                </mesh>
              </group>
            </group>
            {/* finish line */}
            <mesh position={[xEnd + 0.03, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.05, lw]} />
              <meshBasicMaterial color={finishColor} toneMapped={false} />
            </mesh>
            {/* padded catch box */}
            <group position={[boxX, 0, 0]}>
              <mesh position={[0.12, 0.17, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.24, 0.34, lw + 0.12]} />
                <meshStandardMaterial color="#26334d" roughness={0.9} />
              </mesh>
              <mesh position={[-0.04, 0.15, 0]} castShadow>
                <boxGeometry args={[0.08, 0.26, lw * 0.95]} />
                <meshStandardMaterial color="#ff5a6e" roughness={0.95} emissive="#ff5a6e" emissiveIntensity={0.12} />
              </mesh>
            </group>
          </group>
        );
      })}
    </group>
  );
};

// ---------------------------------------------------------------- glowing trail (additive tube, head stops at the racer)
const Trail: React.FC<{rc: Racer; ramp: RaceProps['ramp']; release: number; st: number; tail?: number}> = ({rc, ramp, release, st, tail}) => {
  const geo = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const t1 = st - (rc.r * 1.2) / Math.max(0.3, rc.a * Math.max(0.05, st - release));
    for (let t = tail ? Math.max(release, t1 - tail) : release; t <= t1; t += 1 / 120) pts.push(racerAt(rc, ramp, release, t).pos);
    const clean = pts.filter((p, k) => k === 0 || p.distanceTo(pts[k - 1]) > 1e-3);
    if (clean.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(clean);
    return new THREE.TubeGeometry(curve, Math.min(300, clean.length * 2), Math.max(0.012, rc.r * 0.18), 10, false);
  }, [rc, ramp, release, st, tail]);
  if (!geo) return null;
  const c = new THREE.Color(rc.trail);
  return (
    <group>
      <mesh geometry={geo}>
        <meshBasicMaterial color={c.clone().multiplyScalar(2.4)} toneMapped={false} transparent opacity={0.9} blending={THREE.AdditiveBlending} depthWrite={false} />
      </mesh>
    </group>
  );
};

// ---------------------------------------------------------------- overlays (never inside the 3D scene: no bloom on text)
const lum = (hex: string) => {
  const c = new THREE.Color(hex);
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
};
const Cards: React.FC<{cards: Card[]; vt: number; w: number; h: number}> = ({cards, vt, w, h}) => {
  const {fps} = useVideoConfig();
  const S = h / 1080;
  return (
    <AbsoluteFill style={{fontFamily: DISPLAY, pointerEvents: 'none'}}>
      {cards.map((c, i) => {
        if (vt < c.from || vt > c.to) return null;
        const o = interpolate(vt, [c.from, c.from + 0.12, c.to - 0.15, c.to], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
        const s = spring({frame: Math.round((vt - c.from) * fps), fps, config: {damping: 12, stiffness: 180}});
        const box = {background: 'linear-gradient(180deg, rgba(14,24,40,0.9), rgba(6,12,24,0.94))', border: '3px solid rgba(255,255,255,0.28)', borderRadius: 26 * S, boxShadow: '0 10px 30px rgba(0,0,0,0.45)'};
        switch (c.kind) {
          case 'question':
            return (
              <div key={i} style={{position: 'absolute', top: 46 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{...box, padding: `${14 * S}px ${40 * S}px`, transform: `scale(${0.85 + 0.15 * s})`}}>
                  <div style={{fontSize: 76 * S, color: '#ffffff', lineHeight: 1.02, textAlign: 'center'}}>{c.text}</div>
                </div>
              </div>
            );
          case 'chips':
            return (
              <div key={i} style={{position: 'absolute', top: (c.at === 'bottom' ? 900 : 170) * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', gap: 22 * S, opacity: o}}>
                {(c.items ?? []).map((it, k) => {
                  const sk = spring({frame: Math.round((vt - c.from - k * 0.18) * fps), fps, config: {damping: 11, stiffness: 190}});
                  return (
                    <div key={it.key} style={{display: 'flex', alignItems: 'center', gap: 12 * S, background: `linear-gradient(180deg, ${it.color}, ${it.color}cc)`, borderRadius: 28 * S, padding: `${6 * S}px ${26 * S}px ${6 * S}px ${8 * S}px`, border: '3px solid rgba(255,255,255,0.6)', transform: `scale(${Math.max(0, sk)})`}}>
                      <div style={{width: 64 * S, height: 64 * S, borderRadius: 40 * S, background: 'rgba(10,20,36,0.35)', color: lum(it.color) > 0.6 ? '#0b1320' : '#fff', fontSize: 46 * S, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>{it.key}</div>
                      <div style={{fontSize: 54 * S, color: lum(it.color) > 0.6 ? '#0b1320' : '#fff'}}>{it.label}</div>
                    </div>
                  );
                })}
              </div>
            );
          case 'count': {
            const n = Math.max(1, 3 - Math.floor((vt - c.from) / ((c.to - c.from) / 3)));
            const ph = ((vt - c.from) / ((c.to - c.from) / 3)) % 1;
            return (
              <div key={i} style={{position: 'absolute', top: 272 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{width: 120 * S, height: 120 * S, borderRadius: 70 * S, border: `${8 * S}px solid #ffd23f`, background: 'rgba(6,12,24,0.85)', color: '#fff', fontSize: 84 * S, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: `scale(${1.12 - 0.12 * Math.min(1, ph * 4)})`}}>{n}</div>
              </div>
            );
          }
          case 'label':
            return (
              <div key={i} style={{position: 'absolute', top: 40 * S, left: 46 * S, opacity: o, background: '#ff3d6e', color: '#fff', fontSize: 40 * S, padding: `${4 * S}px ${18 * S}px`, borderRadius: 12 * S}}>{c.text}</div>
            );
          case 'winner':
            return (
              <div key={i} style={{position: 'absolute', top: 60 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{...box, padding: `${10 * S}px ${36 * S}px`, transform: `scale(${0.8 + 0.2 * s})`, display: 'flex', alignItems: 'center', gap: 18 * S}}>
                  <div style={{width: 62 * S, height: 62 * S, borderRadius: 40 * S, background: '#22c55e', color: '#fff', fontSize: 46 * S, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>✓</div>
                  <div style={{fontSize: 78 * S, color: '#fff'}}>{c.text}</div>
                </div>
              </div>
            );
          case 'why':
            return (
              <div key={i} style={{position: 'absolute', top: 180 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{background: '#fff', borderRadius: 22 * S, padding: `${10 * S}px ${32 * S}px`, fontSize: 52 * S, color: '#0b1320', transform: `scale(${0.85 + 0.15 * s})`}}>{c.text}</div>
              </div>
            );
          case 'score':
            return (
              <div key={i} style={{position: 'absolute', top: 40 * S, right: 46 * S, opacity: o, ...box, padding: `${6 * S}px ${22 * S}px`, fontSize: 44 * S, color: '#ffd23f'}}>{c.text}</div>
            );
          case 'next':
            return (
              <div key={i} style={{position: 'absolute', bottom: 60 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{background: '#ffd23f', borderRadius: 22 * S, padding: `${10 * S}px ${34 * S}px`, fontSize: 58 * S, color: '#0b1320', transform: `scale(${0.85 + 0.15 * s})`}}>{c.text}</div>
              </div>
            );
          case 'tag':
            return (
              <div key={i} style={{position: 'absolute', bottom: 54 * S, left: 46 * S, opacity: o, ...box, padding: `${6 * S}px ${22 * S}px`, fontSize: 40 * S, color: '#ffffff'}}>{c.text}</div>
            );
          case 'bracket': {
            const rows = c.rows ?? [];
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o, background: 'rgba(4,8,16,0.55)'}}>
                <div style={{...box, padding: `${24 * S}px ${40 * S}px`, transform: `scale(${0.9 + 0.1 * s})`, minWidth: 900 * S}}>
                  <div style={{fontSize: 64 * S, color: '#ffd23f', textAlign: 'center', marginBottom: 14 * S}}>{c.text}</div>
                  {rows.map((r, k) => (
                    <div key={k} style={{display: 'flex', justifyContent: 'space-between', gap: 24 * S, fontSize: 46 * S, color: '#fff', padding: `${6 * S}px 0`, borderTop: k ? '2px solid rgba(255,255,255,0.12)' : undefined}}>
                      <span style={{color: r[2] === r[0] ? '#7dffb0' : r[2] ? 'rgba(255,255,255,0.45)' : '#fff'}}>{r[0]}</span>
                      <span style={{color: 'rgba(255,255,255,0.5)'}}>VS</span>
                      <span style={{color: r[2] === r[1] ? '#7dffb0' : r[2] ? 'rgba(255,255,255,0.45)' : '#fff'}}>{r[1]}</span>
                    </div>
                  ))}
                </div>
              </AbsoluteFill>
            );
          }
          default:
            return null;
        }
      })}
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- ceremony pieces (plain shapes)
const Extra: React.FC<{e: NonNullable<RaceProps['extras']>[number]; vt: number}> = ({e, vt}) => {
  if (e.from !== undefined && vt < e.from) return null;
  const k = e.from === undefined ? 1 : ease(Math.min(1, (vt - e.from) / 0.5));
  const s = (e.s ?? 1) * (0.6 + 0.4 * k);
  if (e.kind === 'podium')
    return (
      <group position={e.pos} scale={s}>
        {[[0, 0.5, '#d9a21b'], [-0.62, 0.34, '#b8c2cc'], [0.62, 0.24, '#b4743a']].map(([x, h, c], i) => (
          <mesh key={i} position={[x as number, (h as number) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.6, h as number, 0.6]} />
            <meshStandardMaterial color={c as string} roughness={0.35} metalness={0.5} />
          </mesh>
        ))}
      </group>
    );
  const pts = [[0, 0], [0.14, 0], [0.14, 0.04], [0.05, 0.06], [0.04, 0.2], [0.07, 0.24], [0.16, 0.3], [0.19, 0.46], [0.18, 0.47]].map(([x, y]) => new THREE.Vector2(x, y));
  return (
    <group position={e.pos} scale={s} rotation={[0, vt * 0.6, 0]}>
      <mesh castShadow>
        <latheGeometry args={[pts, 48]} />
        <meshStandardMaterial color="#ffcf4a" roughness={0.18} metalness={1} emissive="#ffb300" emissiveIntensity={0.25} side={THREE.DoubleSide} />
      </mesh>
      {[1, -1].map((d) => (
        <mesh key={d} position={[d * 0.2, 0.36, 0]} rotation={[0, 0, Math.PI / 2]}>
          <torusGeometry args={[0.06, 0.012, 8, 24, Math.PI]} />
          <meshStandardMaterial color="#ffcf4a" roughness={0.18} metalness={1} />
        </mesh>
      ))}
    </group>
  );
};

// ---------------------------------------------------------------- composition
export const RaceShow: React.FC<RaceProps> = (p) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const vt = frame / fps;
  const st = simTime(p.time, vt);
  const followP = (k: string, t: number): [number, number] => {
    const rc = p.racers.find((r) => r.key === k);
    if (!rc) return [0, 0];
    const q = racerAt(rc, p.ramp, p.release, simTime(p.time, t)).pos;
    return [q.x, q.y];
  };
  const c = camAt(p.shots, vt, followP);
  const states = p.racers.map((rc) => racerAt(rc, p.ramp, p.release, st));
  const trailWin = (p.trails ?? []).find((w) => vt >= w.from && vt <= w.to);
  const world = {
    camAt: (t: number) => camAt(p.shots, t, followP),
    objAt: (k: string, t: number) => {
      const rc = p.racers.find((r) => r.key === k);
      return rc ? racerAt(rc, p.ramp, p.release, simTime(p.time, t)).pos : null;
    },
  };
  const {xEnd} = rampGeo(p.ramp);
  return (
    <AbsoluteFill style={{background: '#05080d'}}>
      <ThreeCanvas width={p.w} height={p.h} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.0}}>
        <Cam c={c} />
        <CineEnv />
        <CineLights look={p.look} c={[xEnd / 2, 0, 0]} s={1.2} />
        <hemisphereLight args={['#dfeef5', '#101418', 0.7]} />
        <directionalLight position={[xEnd + 3, 6, 5]} intensity={2.2} color={p.look.key} castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-camera-left={-6} shadow-camera-right={6} shadow-camera-top={6} shadow-camera-bottom={-3} />
        <directionalLight position={[-3, 4, 4]} intensity={0.9} color={p.look.rim} />
        <CinematicChamber look={p.look} cx={xEnd / 2} zBack={-7} W={34} H={14} D={40} ruler={p.ruler} />
        <Lanes ramp={p.ramp} vt={vt} st={st} release={p.release} finishColor="#ffffff" />
        {p.racers.map((rc, i) => {
          const ln = p.ramp.lanes[rc.lane];
          if (ln?.addAt !== undefined && vt < ln.addAt + 0.9) return null;
          const s = states[i];
          const pl = (p.placed ?? []).find((q) => q.key === rc.key && vt >= q.from);
          if (pl)
            return (
              <group key={rc.key} position={[pl.pos[0], pl.pos[1] + rc.r, pl.pos[2]]}>
                <RacerModel rc={rc} />
              </group>
            );
          return (
            <group key={rc.key} position={s.pos} rotation={[0, 0, s.tilt + s.roll]}>
              <RacerModel rc={rc} />
            </group>
          );
        })}
        {trailWin && p.racers.map((rc) => <Trail key={rc.key} rc={rc} ramp={p.ramp} release={p.release} st={st} tail={trailWin.tail} />)}
        {(p.extras ?? []).map((e, i) => <Extra key={i} e={e} vt={vt} />)}
        {p.host && <HostPilot cfg={p.host} vt={vt} world={world} />}
        <Fx replay={false} bloom={0.6} threshold={1.0} vignette={0.3} replayVignette={0.4} hdr />
      </ThreeCanvas>
      <Cards cards={p.cards} vt={vt} w={p.w} h={p.h} />
    </AbsoluteFill>
  );
};

export const calculateRaceMetadata: CalculateMetadataFunction<RaceProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: Math.round(props.seconds * (props.fps ?? 30)), fps: props.fps ?? 30});
