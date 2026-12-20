// Ramp races: identical metal lanes, racers released together by the host's lever, real-time race, slow-motion
// replay with glowing trails, and simple broadcast-style overlays. Every racer moves by its equation of motion
// (rolling: a = g·sinθ/(1+k); sliding: a = g·(sinθ − μ·cosθ)), checked against the simulator before rendering.
// Everything specific to an episode (racers, words, cameras, host poses) arrives as props.
import React, {useMemo} from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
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
export type Shot = {t: number; pos: V3; target: V3; fov: number; cut?: boolean; follow?: string; lin?: boolean}; // follow: pos/target x and y are offsets from that racer (z stays absolute)
export type TimeMap = {vt: number; st: number; speed: number}[]; // from video time vt on, sim time runs at `speed`
export type Card = {
  from: number;
  to: number;
  kind: 'question' | 'chips' | 'count' | 'label' | 'winner' | 'why' | 'score' | 'next' | 'bracket' | 'tag' | 'stamp' | 'diagram' | 'massdots' | 'energy' | 'lines';
  shapes?: {label: string; mass: 'solid' | 'hollow' | 'slide'; color: string}[]; // diagram: where each racer's mass sits, spinning
  bars?: {label: string; color: string; speed: number; spin: number; heat?: number}[]; // energy: shares of the drop's energy (0-1)
  side?: 'left' | 'right'; // massdots / energy: which side of the frame the panel sits on
  sub?: string; // diagram: a real-world example line
  pos?: [number, number]; // tag: centre position in % of the frame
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
  ramp: {len: number; angle: number; laneW: number; runout: number; lanes: Lane[]; metal?: string; metalRough?: number; rails?: boolean; gateX: number; finishPlane?: boolean}; // gateX: the vertical start plate every racer rests against (fronts level); the finish is the vertical plane at the foot of the slope
  release: number; // sim time of the release
  racers: Racer[];
  time?: TimeMap;
  trails?: {from: number; to: number; tail?: number}[]; // video-time windows where trails are drawn (tail: only the last `tail` sim seconds)
  host?: HostConfig;
  hostHide?: {from: number; to: number}[]; // video-time windows where the host is left out of shot (his lever stays)
  shots: Shot[];
  cards: Card[];
  ruler?: {x: number; z: number};
  scalePost?: V3;
  hall?: {W: number; H: number; D: number; zBack: number};
  exposure?: number;
  mirror?: boolean;
  trailGlow?: number; // trail brightness; above 1 the trails bloom (thumbnails, hero shots)
  rimBoost?: number;
  keyScale?: number; // strength of the main directional (sun) light, default 1 (lower = less glare on the metal) // strength of the white rim light from behind the start gates (default 1) // floor reflection on (default) or off (e.g. a floor-level camera that should show no racer reflections)
  extras?: {kind: 'podium' | 'trophy'; pos: V3; s?: number; from?: number}[]; // ceremony set pieces
  placed?: {key: string; from: number; pos: V3}[]; // a racer shown at a fixed spot (e.g. on the podium) from video time `from`
  glow?: {key: string; from: number; to?: number; color?: string}[]; // a soft halo around a racer (e.g. the winner)
};

// ---------------------------------------------------------------- motion (pure functions of sim time)
export const rampGeo = (ramp: RaceProps['ramp']) => {
  const th = (ramp.angle * Math.PI) / 180;
  return {th, H: ramp.len * Math.sin(th), xEnd: ramp.len * Math.cos(th), boxX: ramp.len * Math.cos(th) + ramp.runout};
};
// horizontal distance from a racer's centre to its front-most point while it sits on the slope
const frontOf = (rc: Racer, th: number) => (rc.look === 'ice' ? rc.r * (Math.cos(th) + Math.sin(th)) : rc.r);
export const racerAt = (rc: Racer, ramp: RaceProps['ramp'], release: number, st: number) => {
  const {th, H, xEnd, boxX} = rampGeo(ramp);
  const tau = Math.max(0, st - release);
  const lift = rc.r; // centre above the surface
  // rest: front-most point touching the vertical start plate at gateX
  const s0 = (ramp.gateX - frontOf(rc, th) - Math.sin(th) * lift) / Math.cos(th);
  // the front reaches the vertical finish plane (x = foot of the slope) after the same slope distance for every racer
  const tFront = Math.sqrt((2 * ((xEnd - ramp.gateX) / Math.cos(th))) / rc.a);
  const tRampC = Math.sqrt((2 * (ramp.len - s0)) / rc.a); // the centre's contact point reaches the foot of the slope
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
  const x = Math.max(0, Math.min(1, (vt - a.t) / (b.t - a.t)));
  const u = b.lin ? x : ease(x); // lin: dense computed tracks move at a steady speed between keys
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
  camera.layers.enable(1);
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
// cast iron: fine pitted surface + a few shallow dents (bump map, deterministic so every frame matches)
let ironBump: THREE.CanvasTexture | null = null;
const ironTex = () => {
  if (ironBump) return ironBump;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ironBump = tex(512, 256, (g) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 2600; i++) {
      const v = 90 + rnd() * 80;
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rnd() * 512, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    for (let i = 0; i < 5; i++) {
      const x = rnd() * 512, y = 40 + rnd() * 176, r = 10 + rnd() * 16;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(40,40,40,0.9)');
      gr.addColorStop(1, 'rgba(128,128,128,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
  ironBump.colorSpace = THREE.NoColorSpace;
  return ironBump;
};
const RacerModel: React.FC<{rc: Racer}> = ({rc}) => {
  const m = useMemo(() => {
    const r = rc.r;
    const w = rc.w ?? r * 2;
    switch (rc.look) {
      case 'iron':
        return <mesh castShadow><sphereGeometry args={[r, 64, 40]} /><meshStandardMaterial color="#1a1d22" roughness={0.38} metalness={0.7} bumpMap={ironTex()} bumpScale={0.6} envMapIntensity={0.9} userData={{env: true}} /></mesh>;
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
            <mesh castShadow><cylinderGeometry args={[r, r, w, 40, 1, true]} /><meshStandardMaterial color="#c3ccd5" roughness={0.28} metalness={0.85} side={THREE.FrontSide} envMapIntensity={1.3} userData={{env: true}} /></mesh>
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
        const sz = r * 2;
        const geo = new RoundedBoxGeometry(sz, sz * 0.95, sz, 4, sz * 0.2);
        const bubbles: [number, number, number, number][] = [[0.12, 0.1, 0.05, 0.035], [-0.15, -0.05, 0.12, 0.025], [0.05, -0.18, -0.1, 0.03], [-0.08, 0.16, -0.14, 0.02], [0.18, -0.12, 0.16, 0.02], [-0.2, 0.02, -0.02, 0.028]];
        const shine: [number, number, number, number, number][] = [[0.18, 0.476, 0.1, 0.16, 0.07], [-0.12, 0.476, -0.16, 0.09, 0.05], [0.501, 0.15, 0.2, 0.05, 0.12]];
        return (
          <group>
            <mesh castShadow geometry={geo}>
              <meshPhysicalMaterial color="#9fdcff" roughness={0.08} transmission={0.6} thickness={sz} ior={1.31} attenuationColor="#4fb0ea" attenuationDistance={sz * 1.1} clearcoat={1} clearcoatRoughness={0.04} specularIntensity={1} envMapIntensity={1.4} emissive="#3a9ad6" emissiveIntensity={0.1} userData={{env: true}} />
            </mesh>
            <mesh geometry={geo} scale={1.01}>
              <meshStandardMaterial color="#f4fbff" roughness={0.9} transparent opacity={0.12} depthWrite={false} />
            </mesh>
            {bubbles.map(([x, y, z, d], i) => (
              <mesh key={`b${i}`} position={[x * sz, y * sz, z * sz]}>
                <sphereGeometry args={[d * sz, 10, 8]} />
                <meshBasicMaterial color="#ffffff" transparent opacity={0.55} toneMapped={false} />
              </mesh>
            ))}
            {/* a hairline crack inside */}
            <mesh position={[0.02 * sz, 0, 0.04 * sz]} rotation={[0.5, 0.8, 0.3]}>
              <planeGeometry args={[sz * 0.55, sz * 0.05]} />
              <meshBasicMaterial color="#ffffff" transparent opacity={0.45} side={THREE.DoubleSide} toneMapped={false} depthWrite={false} />
            </mesh>
            {/* clear shiny highlights (melt-water sheen) */}
            {shine.map(([x, y, z, w, h], i) => (
              <mesh key={`s${i}`} position={[x * sz, y * sz, z * sz]} rotation={i < 2 ? [-Math.PI / 2, 0, 0] : [0, Math.PI / 2, 0]} scale={[w * sz, h * sz, 1]}>
                <circleGeometry args={[0.5, 20]} />
                <meshBasicMaterial color="#ffffff" transparent opacity={0.8} toneMapped={false} depthWrite={false} />
              </mesh>
            ))}
          </group>
        );
      }
    }
  }, [rc]);
  return m;
};

const checkers: Record<string, THREE.Material> = {};
const checkerMat = (c: string) => {
  if (!checkers[c]) {
    const t = tex(32, 256, (g) => {
      for (let i = 0; i < 2; i++) for (let j = 0; j < 16; j++) { g.fillStyle = (i + j) % 2 ? '#111418' : c; g.fillRect(i * 16, j * 16, 16, 16); }
    });
    t.magFilter = THREE.NearestFilter;
    checkers[c] = new THREE.MeshBasicMaterial({map: t, toneMapped: false});
  }
  return checkers[c];
};

// a 2 m measuring post with a tick every 10 cm and "1 m" / "2 m" labels (labels hidden from the floor mirror)
const ScalePost: React.FC<{at: V3}> = ({at}) => {
  const lbl = useMemo(() => ['1 m', '2 m'].map((txt) => {
    const t = tex(256, 128, (g) => { g.fillStyle = '#0b1320'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#ffffff'; g.font = 'bold 84px sans-serif'; g.textAlign = 'center'; g.fillText(txt, 128, 96); });
    return new THREE.MeshBasicMaterial({map: t, toneMapped: false});
  }), []);
  return (
    <group position={at}>
      <mesh position={[0, 1, 0]} castShadow><boxGeometry args={[0.06, 2, 0.06]} /><meshStandardMaterial color="#f2f4f7" roughness={0.5} /></mesh>
      {Array.from({length: 21}, (_, i) => (
        <mesh key={i} position={[0.05, i * 0.1, 0]}><boxGeometry args={[i % 10 ? 0.05 : 0.12, 0.012, 0.065]} /><meshBasicMaterial color={i % 10 ? '#20262e' : '#e2475a'} toneMapped={false} /></mesh>
      ))}
      {lbl.map((m, i) => (
        <mesh key={i} material={m} position={[0.2, (i + 1) * 1.0, 0.035]} layers={1}><planeGeometry args={[0.26, 0.13]} /></mesh>
      ))}
    </group>
  );
};

// ---------------------------------------------------------------- the set: twin (or triple) metal lanes
const Lanes: React.FC<{ramp: RaceProps['ramp']; vt: number; st: number; release: number; finishColor: string}> = ({ramp, vt, st, release, finishColor}) => {
  const {th, H, xEnd, boxX} = rampGeo(ramp);
  const metal = ramp.metal ?? '#6f7a86';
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
                <meshStandardMaterial color={metal} roughness={ramp.metalRough ?? 0.5} metalness={0.45} envMapIntensity={0.35} userData={{env: true}} />
              </mesh>
              {(ramp.rails ?? true) && [1, -1].map((s) => (
                <group key={s} position={[0, 0.03, (s * (lw + 0.04)) / 2]}>
                  <mesh>
                    <boxGeometry args={[ramp.len, 0.08, 0.02]} />
                    <meshPhysicalMaterial color="#dff1ff" roughness={0.05} transparent opacity={0.07} depthWrite={false} />
                  </mesh>
                  <mesh position={[0, 0.041, 0]}>
                    <boxGeometry args={[ramp.len, 0.006, 0.022]} />
                    <meshStandardMaterial color="#2a3340" roughness={0.5} metalness={0.6} />
                  </mesh>
                </group>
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
              <meshStandardMaterial color={metal} roughness={0.5} metalness={0.45} envMapIntensity={0.35} userData={{env: true}} />
            </mesh>
            {[1, -1].map((s) => (
              <group key={s} position={[(xEnd + boxX) / 2, 0.03, (s * (lw + 0.04)) / 2]}>
                <mesh>
                  <boxGeometry args={[boxX - xEnd, 0.08, 0.02]} />
                  <meshPhysicalMaterial color="#dff1ff" roughness={0.05} transparent opacity={0.07} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.041, 0]}>
                  <boxGeometry args={[boxX - xEnd, 0.006, 0.022]} />
                  <meshStandardMaterial color="#2a3340" roughness={0.5} metalness={0.6} />
                </mesh>
              </group>
            ))}
            {/* start gate: a vertical clear plate that drops into the deck when the lever is pulled */}
            <group position={[ramp.gateX + 0.012, H - ramp.gateX * Math.tan(th), 0]}>
              <group position={[0, -gateOpen * 0.14, 0]} scale={[1, Math.max(0.001, 1 - gateOpen), 1]}>
                <mesh position={[0, 0.06, 0]}>
                  <boxGeometry args={[0.02, 0.14, lw * 0.96]} />
                  <meshPhysicalMaterial color="#e8f4ff" roughness={0.05} transparent opacity={0.08} depthWrite={false} />
                </mesh>
                <mesh position={[0, 0.13, 0]}>
                  <boxGeometry args={[0.024, 0.012, lw * 0.96]} />
                  <meshStandardMaterial color="#ffb02e" roughness={0.45} emissive="#ffb02e" emissiveIntensity={0.3} />
                </mesh>
              </group>
            </group>
            {/* finish line */}
            <mesh position={[xEnd + 0.03, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={checkerMat(finishColor)}>
              <planeGeometry args={[0.06, lw]} />
            </mesh>
            {ramp.finishPlane && i === 0 && (
              // photo-finish post behind the far lane, exactly on the finish plane: seen from a camera on that plane it is one vertical line
              <mesh position={[xEnd, 0.3, ln.z - lw / 2 - 0.16]}>
                <boxGeometry args={[0.004, 0.6, 0.02]} />
                <meshBasicMaterial color="#ff2d55" toneMapped={false} />
              </mesh>
            )}
            {ramp.finishPlane && (
              <mesh position={[xEnd, 0.2, 0]} rotation={[0, Math.PI / 2, 0]}>
                <planeGeometry args={[lw + 0.1, 0.4]} />
                <meshBasicMaterial color="#ff3d6e" transparent opacity={0.28} toneMapped={false} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            )}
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
const Trail: React.FC<{rc: Racer; ramp: RaceProps['ramp']; release: number; st: number; tail?: number; glow?: number}> = ({rc, ramp, release, st, tail, glow = 1}) => {
  const geos = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    // the head stops one radius behind the racer (by distance, so big and small racers both get a trail)
    const tau = Math.max(0, st - release);
    const gap = rc.r; // same rule for every racer: the path trail of its centre, ending at its back edge
    const t1 = release + Math.sqrt(Math.max(0, tau * tau - (2 * gap) / rc.a));
    for (let t = tail ? Math.max(release, t1 - tail) : release; t <= t1; t += 1 / 120) pts.push(racerAt(rc, ramp, release, t).pos);
    const clean = pts.filter((p, k) => k === 0 || p.distanceTo(pts[k - 1]) > 1e-3);
    if (clean.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(clean);
    const rad = Math.min(0.016, Math.max(0.004, rc.r * 0.2)); // thin line of the centre's path, readable at any camera distance
    return [new THREE.TubeGeometry(curve, Math.min(300, clean.length * 2), rad, 10, false), new THREE.TubeGeometry(curve, Math.min(300, clean.length * 2), rad * 1.8, 10, false)];
  }, [rc, ramp, release, st, tail]);
  if (!geos) return null;
  const [geo, geoHalo] = geos;
  const c = new THREE.Color(rc.trail);
  // same brightness for every colour: lift the colour until its luminance reaches the same target (yellow, teal, red...)
  const L = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  const core = c.clone().multiplyScalar(Math.min(1.6, 0.82 / Math.max(0.05, L)));
  core.r = Math.min(1, core.r); core.g = Math.min(1, core.g); core.b = Math.min(1, core.b);
  core.multiplyScalar(glow);
  return (
    <group>
      <mesh geometry={geo} renderOrder={2}>
        <meshBasicMaterial color={core} toneMapped={false} transparent opacity={0.95} depthWrite={false} />
      </mesh>
      <mesh geometry={geoHalo!} renderOrder={1}>
        <meshBasicMaterial color={core.clone().multiplyScalar(0.45)} toneMapped={false} transparent opacity={0.55} blending={THREE.AdditiveBlending} depthWrite={false} />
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
  const S = Math.min(w, h) / 1080; // 16:9 and 9:16 alike: sized on the short side
  const MW = w * 0.9; // text boxes wrap inside the frame (portrait Shorts)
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
                <div style={{...box, padding: `${14 * S}px ${40 * S}px`, transform: `scale(${0.85 + 0.15 * s})`, maxWidth: MW}}>
                  <div style={{fontSize: 76 * S, color: '#ffffff', lineHeight: 1.02, textAlign: 'center'}}>{c.text}</div>
                </div>
              </div>
            );
          case 'chips':
            return (
              <div key={i} style={{position: 'absolute', ...(c.at === 'bottom' ? {bottom: 150 * S} : {top: 170 * S}), left: 0, right: 0, display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 22 * S, opacity: o}}>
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
              <div key={i} style={{position: 'absolute', top: 36 * S, right: 46 * S, display: 'flex', justifyContent: 'center', opacity: o}}>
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
                <div style={{...box, padding: `${10 * S}px ${36 * S}px`, transform: `scale(${0.8 + 0.2 * s})`, display: 'flex', alignItems: 'center', gap: 18 * S, maxWidth: MW}}>
                  <div style={{width: 62 * S, height: 62 * S, borderRadius: 40 * S, background: '#22c55e', color: '#fff', fontSize: 46 * S, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>✓</div>
                  <div style={{fontSize: 78 * S, color: '#fff'}}>{c.text}</div>
                </div>
              </div>
            );
          case 'why':
            return (
              <div key={i} style={{position: 'absolute', top: 180 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{background: '#fff', borderRadius: 22 * S, padding: `${10 * S}px ${32 * S}px`, fontSize: 52 * S, color: '#0b1320', transform: `scale(${0.85 + 0.15 * s})`, maxWidth: MW, textAlign: 'center'}}>{c.text}</div>
              </div>
            );
          case 'score':
            return (
              c.at === 'bottom' ? (
                <div key={i} style={{position: 'absolute', bottom: 34 * S, left: 46 * S, opacity: o}}>
                  <div style={{...box, padding: `${6 * S}px ${22 * S}px`, fontSize: 44 * S, color: '#ffd23f'}}>{c.text}</div>
                </div>
              ) : (
                <div key={i} style={{position: 'absolute', top: 40 * S, right: 46 * S, opacity: o, ...box, padding: `${6 * S}px ${22 * S}px`, fontSize: 44 * S, color: '#ffd23f'}}>{c.text}</div>
              )
            );
          case 'next':
            return (
              <div key={i} style={{position: 'absolute', top: 60 * S, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{background: '#ffd23f', borderRadius: 22 * S, padding: `${10 * S}px ${34 * S}px`, fontSize: 58 * S, color: '#0b1320', transform: `scale(${0.85 + 0.15 * s})`, maxWidth: MW, textAlign: 'center', boxShadow: `0 0 ${30 * S}px rgba(255,210,63,0.55)`}}>{c.text}</div>
              </div>
            );
          case 'diagram': {
            // where the mass sits decides how much of the energy goes into spinning instead of speed
            const ang = (vt - c.from) * 2.4;
            const shapes = c.shapes ?? [];
            const R0 = 120 * S;
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o, background: 'rgba(4,10,20,0.55)'}}>
                <div style={{...box, padding: `${26 * S}px ${46 * S}px`, transform: `scale(${0.9 + 0.1 * s})`}}>
                  <div style={{fontSize: 58 * S, color: '#ffffff', textAlign: 'center', marginBottom: 18 * S}}>{c.text}</div>
                  <div style={{display: 'flex', gap: 80 * S, justifyContent: 'center'}}>
                    {shapes.map((sh, k) => {
                      const spin = sh.mass === 'slide' ? 0 : ang * (sh.mass === 'hollow' ? 0.7 : 1);
                      return (
                        <div key={k} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 * S}}>
                          <svg width={R0 * 2 + 20} height={R0 * 2 + 20} viewBox={`${-R0 - 10} ${-R0 - 10} ${R0 * 2 + 20} ${R0 * 2 + 20}`}>
                            {sh.mass === 'slide' ? (
                              <rect x={-R0 * 0.7} y={-R0 * 0.7} width={R0 * 1.4} height={R0 * 1.4} rx={R0 * 0.18} fill={sh.color} opacity={0.9} />
                            ) : (
                              <g transform={`rotate(${(spin * 180) / Math.PI})`}>
                                {sh.mass === 'solid' ? <circle r={R0} fill={sh.color} /> : <circle r={R0 * 0.86} fill="none" stroke={sh.color} strokeWidth={R0 * 0.28} />}
                                {/* mass dots: spread through the ball, or all at the rim */}
                                {(sh.mass === 'solid' ? [[0.25, 0], [0.55, 1.5], [0.4, 3.4], [0.7, 4.6], [0.15, 2.4]] : [[0.86, 0], [0.86, 1.26], [0.86, 2.51], [0.86, 3.77], [0.86, 5.03]]).map(([rr, a], j) => (
                                  <circle key={j} cx={Math.cos(a) * rr * R0} cy={Math.sin(a) * rr * R0} r={R0 * 0.09} fill="#0b1320" />
                                ))}
                              </g>
                            )}
                            {sh.mass !== 'slide' && <path d={`M ${R0 * 1.02} ${-R0 * 0.3} A ${R0 * 1.06} ${R0 * 1.06} 0 0 1 ${R0 * 0.3} ${R0 * 1.02}`} fill="none" stroke="#ffffff" strokeWidth={6 * S} />}
                          </svg>
                          <div style={{fontSize: 46 * S, color: sh.color}}>{sh.label}</div>
                        </div>
                      );
                    })}
                  </div>
                  {c.sub && <div style={{fontSize: 44 * S, color: '#ffd23f', textAlign: 'center', marginTop: 14 * S}}>{c.sub}</div>}
                </div>
              </AbsoluteFill>
            );
          }
          case 'massdots': {
            // dots start scattered, then fly to where each racer's mass really sits (all through it, or out at the rim); then the shapes roll
            const shapes = c.shapes ?? [];
            const R0 = 105 * S;
            const tt = vt - c.from;
            const fly = ease(Math.min(1, Math.max(0, (tt - 0.15) / 0.75)));
            const roll = Math.max(0, tt - 0.95);
            const N = 12;
            return (
              <div key={i} style={{position: 'absolute', top: 150 * S, [c.side === 'right' ? 'right' : 'left']: 60 * S, opacity: o, display: 'flex', flexDirection: 'column', gap: 18 * S, transform: `scale(${0.85 + 0.15 * s})`, transformOrigin: 'top left'}}>
                {c.text && <div style={{...box, alignSelf: 'flex-start', padding: `${6 * S}px ${22 * S}px`, fontSize: 46 * S, color: '#ffffff'}}>{c.text}</div>}
                <div style={{display: 'flex', gap: 34 * S}}>
                  {shapes.map((sh, k) => {
                    const spin = (roll * (sh.mass === 'hollow' ? 3.2 : 4.4) * 180) / Math.PI;
                    return (
                      <div key={k} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 * S}}>
                        <svg width={R0 * 2 + 24} height={R0 * 2 + 24} viewBox={`${-R0 - 12} ${-R0 - 12} ${R0 * 2 + 24} ${R0 * 2 + 24}`}>
                          <circle r={R0 + 6} fill="rgba(6,12,24,0.78)" />
                          <g transform={`rotate(${spin})`}>
                            <circle r={R0} fill="none" stroke={sh.color} strokeWidth={5 * S} />
                            {Array.from({length: N}, (_, j) => {
                              const a0 = j * 2.39996; // scattered start (golden angle spiral)
                              const r0 = 0.25 + 0.6 * ((j * 0.618) % 1);
                              const a1 = sh.mass === 'hollow' ? (j / N) * Math.PI * 2 : a0;
                              const r1 = sh.mass === 'hollow' ? 0.9 : Math.sqrt((j + 0.5) / N) * 0.82;
                              const rr = (r0 + (r1 - r0) * fly) * R0;
                              const aa = a0 + (a1 - a0) * fly;
                              return <circle key={j} cx={Math.cos(aa) * rr} cy={Math.sin(aa) * rr} r={R0 * 0.085} fill={sh.color} />;
                            })}
                          </g>
                        </svg>
                        <div style={{...box, padding: `${4 * S}px ${16 * S}px`, fontSize: 38 * S, color: sh.color}}>{sh.label}</div>
                      </div>
                    );
                  })}
                </div>
                {c.sub && <div style={{...box, alignSelf: 'flex-start', padding: `${6 * S}px ${20 * S}px`, fontSize: 40 * S, color: '#ffd23f', opacity: Math.min(1, Math.max(0, (tt - 1.0) / 0.25))}}>{c.sub}</div>}
              </div>
            );
          }
          case 'energy': {
            // where the drop's energy goes: forward speed (racer colour), spinning (white hatch), heat from friction (orange)
            const bars = c.bars ?? [];
            const tt = vt - c.from;
            const W0 = 620 * S;
            return (
              <div key={i} style={{position: 'absolute', top: 150 * S, [c.side === 'right' ? 'right' : 'left']: 60 * S, opacity: o, transform: `scale(${0.85 + 0.15 * s})`, transformOrigin: 'top left', ...box, padding: `${18 * S}px ${24 * S}px`, display: 'flex', flexDirection: 'column', gap: 14 * S}}>
                {c.text && <div style={{fontSize: 46 * S, color: '#ffffff'}}>{c.text}</div>}
                {bars.map((b, k) => {
                  const g = ease(Math.min(1, Math.max(0, (tt - 0.15 - k * 0.18) / 0.7)));
                  const heat = b.heat ?? 0;
                  return (
                    <div key={k} style={{display: 'flex', flexDirection: 'column', gap: 4 * S}}>
                      <div style={{fontSize: 36 * S, color: b.color}}>{b.label}</div>
                      <div style={{width: W0, height: 46 * S, borderRadius: 10 * S, background: 'rgba(255,255,255,0.1)', display: 'flex', overflow: 'hidden'}}>
                        <div style={{width: W0 * b.speed * g, background: b.color, color: lum(b.color) > 0.55 ? '#0b1320' : '#fff', fontSize: 30 * S, display: 'flex', alignItems: 'center', paddingLeft: 10 * S, whiteSpace: 'nowrap', overflow: 'hidden'}}>SPEED {Math.round(b.speed * 100)}%</div>
                        {b.spin > 0 && <div style={{width: W0 * b.spin * g, background: 'repeating-linear-gradient(135deg, #e8eef6 0 10px, #9aa6b4 10px 20px)', color: '#0b1320', fontSize: 30 * S, display: 'flex', alignItems: 'center', paddingLeft: 8 * S, whiteSpace: 'nowrap', overflow: 'hidden'}}>SPIN {Math.round(b.spin * 100)}%</div>}
                        {heat > 0 && <div style={{width: W0 * heat * g, background: '#ff8a3d', color: '#0b1320', fontSize: 30 * S, display: 'flex', alignItems: 'center', paddingLeft: 8 * S, whiteSpace: 'nowrap', overflow: 'hidden'}}>HEAT {Math.round(heat * 100)}%</div>}
                      </div>
                    </div>
                  );
                })}
                {c.sub && <div style={{fontSize: 38 * S, color: '#ffd23f', opacity: Math.min(1, Math.max(0, (tt - 1.1) / 0.25))}}>{c.sub}</div>}
              </div>
            );
          }
          case 'lines': {
            // a title and short lines that pop in one after another (score tiers, end card)
            const rows = c.rows ?? [];
            const tt = vt - c.from;
            return (
              <div key={i} style={{position: 'absolute', top: 120 * S, [c.side === 'right' ? 'right' : 'left']: 70 * S, opacity: o, ...box, padding: `${20 * S}px ${30 * S}px`, display: 'flex', flexDirection: 'column', gap: 10 * S, transform: `scale(${0.88 + 0.12 * s})`, transformOrigin: 'top left'}}>
                {c.text && <div style={{fontSize: 60 * S, color: '#ffd23f'}}>{c.text}</div>}
                {rows.map((r, k) => {
                  const a = ease(Math.min(1, Math.max(0, (tt - 0.25 - k * 0.3) / 0.25)));
                  return (
                    <div key={k} style={{display: 'flex', gap: 22 * S, alignItems: 'baseline', opacity: a, transform: `translateY(${(1 - a) * 20 * S}px)`}}>
                      <span style={{fontSize: 54 * S, color: '#ffffff', minWidth: 150 * S}}>{r[0]}</span>
                      <span style={{fontSize: 46 * S, color: r[2] ?? '#7dffb0'}}>{r[1]}</span>
                    </div>
                  );
                })}
                {c.sub && <div style={{fontSize: 40 * S, color: '#ff8fb0', opacity: Math.min(1, Math.max(0, (tt - 0.3 - rows.length * 0.3) / 0.25))}}>{c.sub}</div>}
              </div>
            );
          }
          case 'stamp':
            return (
              <AbsoluteFill key={i} style={{justifyContent: c.at === 'top' ? 'flex-start' : 'center', paddingTop: c.at === 'top' ? 90 * S : 0, alignItems: 'center', opacity: o}}>
                <div style={{border: `${10 * S}px solid #ff3d6e`, color: '#ff3d6e', fontSize: 150 * S, padding: `${4 * S}px ${40 * S}px`, borderRadius: 18 * S, transform: `rotate(-8deg) scale(${1.6 - 0.6 * Math.min(1, s)})`, background: 'rgba(255,255,255,0.86)', letterSpacing: 4 * S}}>{c.text}</div>
              </AbsoluteFill>
            );
          case 'tag':
            if (c.pos)
              return (
                <div key={i} style={{position: 'absolute', left: `${c.pos[0]}%`, top: `${c.pos[1]}%`, transform: 'translate(-50%, -50%)', opacity: o, ...box, padding: `${6 * S}px ${22 * S}px`, fontSize: 44 * S, color: '#ffffff'}}>{c.text}</div>
              );
            return (
              <div key={i} style={{position: 'absolute', bottom: 54 * S, left: 46 * S, opacity: o, ...box, padding: `${6 * S}px ${22 * S}px`, fontSize: 40 * S, color: '#ffffff'}}>{c.text}</div>
            );
          case 'bracket': {
            const rows = c.rows ?? [];
            const tt = vt - c.from;
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o, background: 'rgba(4,8,16,0.28)'}}>
                <div style={{...box, padding: `${24 * S}px ${40 * S}px`, transform: `scale(${0.9 + 0.1 * s})`, minWidth: 900 * S}}>
                  <div style={{fontSize: 64 * S, color: '#ffd23f', textAlign: 'center', marginBottom: 14 * S}}>{c.text}</div>
                  {rows.map((r, k) => {
                    const a = ease(Math.min(1, Math.max(0, (tt - 0.12 - k * 0.14) / 0.3)));
                    const pop = r[3] === 'new' ? Math.max(0, 1 - Math.abs(tt - 0.9) / 0.35) : 0; // the result just decided flashes once
                    const col = (n: number) => (r[2] && r[2] !== '' && (r[2] === r[n] || r[2] === 'TIE') ? '#7dffb0' : r[2] ? 'rgba(255,255,255,0.45)' : '#fff');
                    return (
                      <div key={k} style={{display: 'flex', justifyContent: 'space-between', gap: 24 * S, fontSize: 46 * S, color: '#fff', padding: `${6 * S}px ${10 * S}px`, borderTop: k ? '2px solid rgba(255,255,255,0.12)' : undefined, opacity: a, transform: `translateX(${(1 - a) * -60 * S}px) scale(${1 + 0.06 * pop})`, background: pop ? `rgba(125,255,176,${0.22 * pop})` : undefined, borderRadius: 10 * S}}>
                        <span style={{color: col(0)}}>{r[0]}</span>
                        <span style={{color: 'rgba(255,255,255,0.5)'}}>{r[2] === 'TIE' ? 'TIE' : 'VS'}</span>
                        <span style={{color: col(1)}}>{r[1]}</span>
                      </div>
                    );
                  })}
                  {c.sub && <div style={{fontSize: 44 * S, color: '#ff8fb0', textAlign: 'center', marginTop: 12 * S, opacity: Math.min(1, Math.max(0, (tt - 0.7) / 0.25))}}>{c.sub}</div>}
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

// a soft additive halo on the ground around a racer
const haloTex = (() => {
  let t: THREE.Texture | null = null;
  return () => (t ??= tex(128, 128, (g) => {
    const gr = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.45)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }));
})();
const Halo: React.FC<{at: THREE.Vector3; r: number; color: string; k: number}> = ({at, r, color, k}) => (
  <mesh position={[at.x, at.y - r + 0.004, at.z]} rotation={[-Math.PI / 2, 0, 0]} scale={(r * 5 + 0.08) * (0.7 + 0.3 * k)}>
    <planeGeometry args={[1, 1]} />
    <meshBasicMaterial map={haloTex()} color={new THREE.Color(color).multiplyScalar(1.6)} transparent opacity={0.85 * k} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
  </mesh>
);

// the host's own neutral key light: his colours read the same whatever the round's mood colour is
const HostKey: React.FC<{at: number[]}> = ({at}) => {
  const target = useMemo(() => new THREE.Object3D(), []);
  target.position.set(at[0], at[1] + 1.0, at[2]);
  return (
    <>
      <primitive object={target} />
      <spotLight color="#ffffff" position={[at[0] - 1.2, at[1] + 3.6, at[2] + 3.2]} angle={0.32} penumbra={0.7} intensity={2.6} decay={0} target={target} />
      <spotLight color="#ffffff" position={[at[0] + 2.4, at[1] + 2.0, at[2] + 2.2]} angle={0.3} penumbra={0.8} intensity={1.0} decay={0} target={target} />
    </>
  );
};

// ---------------------------------------------------------------- composition
export const RaceShow: React.FC<RaceProps> = (p) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const vt = frame / fps;
  const st = simTime(p.time, vt);
  const followP = (k: string, t: number): [number, number] => {
    const ks = k.split('+');
    const ps = ks.map((kk) => p.racers.find((r) => r.key === kk)).filter(Boolean).map((rc) => racerAt(rc!, p.ramp, p.release, simTime(p.time, t)).pos);
    if (!ps.length) return [0, 0];
    return [ps.reduce((a, q) => a + q.x, 0) / ps.length, ps.reduce((a, q) => a + q.y, 0) / ps.length]; // one key, or the midpoint of several ("A+B")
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
      <ThreeCanvas width={p.w} height={p.h} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: p.exposure ?? 1.0}}>
        <Cam c={c} />
        <CineEnv />
        <CineLights look={p.look} c={[xEnd / 2, 0, 0]} s={1.2} />
        <hemisphereLight args={['#f4f7fb', '#56606c', 0.85]} />
        <directionalLight position={[xEnd + 3, 6, 5]} intensity={2.0 * (p.keyScale ?? 1)} color="#fffaf2" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-camera-left={-6} shadow-camera-right={6} shadow-camera-top={6} shadow-camera-bottom={-3} />
        <directionalLight position={[-3, 4, 4]} intensity={1.1} color={p.look.rim} />
        {/* rim from behind the start gates: dark racers (iron) keep a bright edge */}
        <directionalLight position={[-4, 3.5, -1.5]} intensity={1.6 * (p.rimBoost ?? 1)} color="#ffffff" />
        <CinematicChamber look={p.look} cx={xEnd / 2} zBack={p.hall?.zBack ?? -7} W={p.hall?.W ?? 34} H={p.hall?.H ?? 14} D={p.hall?.D ?? 40} ruler={p.ruler} mirror={p.mirror ?? true} />
        {p.scalePost && <ScalePost at={p.scalePost} />}
        {/* a lit ceiling: upward shots never look into black */}
        {p.hall && (
          <mesh position={[xEnd / 2, p.hall.H - 0.1, p.hall.zBack + p.hall.D / 2]} rotation={[Math.PI / 2, 0, 0]}>
            <planeGeometry args={[p.hall.W, p.hall.D]} />
            <meshStandardMaterial color={p.look.panel ?? p.look.concrete} roughness={0.9} emissive={p.look.panel ?? p.look.concrete} emissiveIntensity={0.35} side={THREE.DoubleSide} />
          </mesh>
        )}
        {p.host && <HostKey at={p.host.at} />}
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
          const gl = (p.glow ?? []).find((g) => g.key === rc.key && vt >= g.from && vt <= (g.to ?? 1e9));
          return (
            <group key={rc.key}>
              {gl && <Halo at={s.pos} r={rc.r} color={gl.color ?? '#ffe27a'} k={Math.min(1, (vt - gl.from) / 0.3)} />}
            <group position={s.pos} rotation={[0, 0, s.tilt + s.roll]}>
              <RacerModel rc={rc} />
            </group>
            </group>
          );
        })}
        {trailWin && p.racers.map((rc) => <Trail key={rc.key} rc={rc} ramp={p.ramp} release={p.release} st={st} tail={trailWin.tail} glow={p.trailGlow ?? 1} />)}
        {(p.extras ?? []).map((e, i) => <Extra key={i} e={e} vt={vt} />)}
        {p.host && <HostPilot cfg={p.host} vt={vt} world={world} hidden={(p.hostHide ?? []).some((w) => vt >= w.from && vt < w.to)} />}
        <Fx replay={false} bloom={0.6} threshold={1.0} vignette={0.3} replayVignette={0.4} hdr />
      </ThreeCanvas>
      <Cards cards={p.cards} vt={vt} w={p.w} h={p.h} />
    </AbsoluteFill>
  );
};

export const calculateRaceMetadata: CalculateMetadataFunction<RaceProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: Math.round(props.seconds * (props.fps ?? 30)), fps: props.fps ?? 30});
