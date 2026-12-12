// Procedural racer rigs. Physics bodies are simple capsules/boxes (see simulate.mjs); everything
// here is visual animation driven by the recorded pose: stride phase from distance travelled,
// lean from speed, tucked legs in the air, a smoothed fall/get-up from the "down" state.
// Original designs: graphite bodies with neon team accents — sporty, not toy-like.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {RacerInfo} from './types';
import type {RacerPose} from './data';

const BASE = '#56627c';
const DARK = '#262d3d';

const useMats = (color: string) =>
  useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({color: BASE, metalness: 0.35, roughness: 0.4}),
      dark: new THREE.MeshStandardMaterial({color: DARK, metalness: 0.4, roughness: 0.6}),
      accent: new THREE.MeshStandardMaterial({color, emissive: color, emissiveIntensity: 0.9, metalness: 0.2, roughness: 0.4}),
      glow: new THREE.MeshStandardMaterial({color, emissive: color, emissiveIntensity: 2.2, toneMapped: false}),
      tyre: new THREE.MeshStandardMaterial({color: '#11141a', roughness: 0.9}),
    }),
    [color],
  );

type Mats = ReturnType<typeof useMats>;

const Limb: React.FC<{len: number; r: number; mat: THREE.Material; rot: [number, number, number]; at: [number, number, number]}> = ({len, r, mat, rot, at}) => (
  <group position={at} rotation={rot}>
    <mesh position={[0, -len / 2, 0]} material={mat}>
      <capsuleGeometry args={[r, Math.max(0.01, len - 2 * r), 4, 8]} />
    </mesh>
  </group>
);

// Upright runner (sprinter / chibi share the rig with different proportions).
const Runner: React.FC<{m: Mats; pose: RacerPose; chibi?: boolean; t: number}> = ({m, pose, chibi, t}) => {
  const s = chibi ? 0.53 : 1; // overall scale; chibi = compact pro runner
  const legLen = chibi ? 0.34 : 0.8;
  const run = Math.min(1, pose.speed / (chibi ? 7 : 9));
  const phase = pose.pos[2] * (chibi ? 4.2 : 2.1) + pose.pos[0] * 0.3;
  const swing = Math.sin(phase) * 0.95 * run;
  const tuck = pose.air ? 0.9 : 0;
  const bob = Math.abs(Math.sin(phase)) * 0.05 * run + Math.sin(t * 3) * 0.008;
  const lean = 0.18 * run;
  const hipY = chibi ? -0.1 : -0.05;
  return (
    <group position={[0, bob, 0]} rotation={[lean, 0, 0]}>
      {/* legs */}
      <Limb len={legLen} r={0.075 * (chibi ? 1.4 : 1)} mat={m.body} at={[-0.11 * (chibi ? 1.2 : 1), hipY, 0]} rot={[swing - tuck, 0, 0.03]} />
      <Limb len={legLen} r={0.075 * (chibi ? 1.4 : 1)} mat={m.body} at={[0.11 * (chibi ? 1.2 : 1), hipY, 0]} rot={[-swing - tuck, 0, -0.03]} />
      {/* torso */}
      <mesh position={[0, chibi ? 0.08 : 0.28, 0]} material={m.body}>
        <capsuleGeometry args={[chibi ? 0.17 : 0.19, chibi ? 0.12 : 0.42, 4, 10]} />
      </mesh>
      <mesh position={[0, chibi ? 0.1 : 0.3, chibi ? 0.16 : 0.18]} material={m.accent}>
        <boxGeometry args={[chibi ? 0.2 : 0.26, chibi ? 0.08 : 0.1, 0.04]} />
      </mesh>
      {/* arms */}
      <Limb len={chibi ? 0.26 : 0.55} r={chibi ? 0.06 : 0.055} mat={m.body} at={[-(chibi ? 0.22 : 0.27), chibi ? 0.18 : 0.48, 0]} rot={[-swing * 0.8, 0, 0.12]} />
      <Limb len={chibi ? 0.26 : 0.55} r={chibi ? 0.06 : 0.055} mat={m.body} at={[chibi ? 0.22 : 0.27, chibi ? 0.18 : 0.48, 0]} rot={[swing * 0.8, 0, -0.12]} />
      {/* helmet with visor band and crest */}
      <group position={[0, chibi ? 0.36 : 0.7, 0]}>
        <mesh material={m.dark}>
          <sphereGeometry args={[chibi ? 0.2 : 0.155, 16, 12]} />
        </mesh>
        <mesh position={[0, 0.0, chibi ? 0.11 : 0.085]} material={m.glow}>
          <boxGeometry args={[chibi ? 0.3 : 0.24, chibi ? 0.07 : 0.05, chibi ? 0.16 : 0.12]} />
        </mesh>
        <mesh position={[0, chibi ? 0.17 : 0.13, -0.03]} rotation={[0.3, 0, 0]} material={m.accent}>
          <boxGeometry args={[0.04, chibi ? 0.1 : 0.07, chibi ? 0.26 : 0.2]} />
        </mesh>
      </group>
      <group scale={s} />
    </group>
  );
};

// Six-legged walker: hex chassis, tripod gait (legs 0,3,4 vs 1,2,5).
const Walker: React.FC<{m: Mats; pose: RacerPose; t: number}> = ({m, pose, t}) => {
  const run = Math.min(1, pose.speed / 6);
  const phase = pose.pos[2] * 4.0;
  const legs = [0, 1, 2, 3, 4, 5].map((i) => {
    const side = i < 3 ? -1 : 1;
    const row = (i % 3) - 1; // front, mid, back
    const group = (i + (side > 0 ? 1 : 0)) % 2;
    const ph = phase + group * Math.PI;
    const lift = Math.max(0, Math.sin(ph)) * 0.2 * run;
    const sweep = Math.cos(ph) * 0.35 * run;
    return {side, row, lift, sweep};
  });
  const bob = Math.sin(phase * 2) * 0.025 * run + Math.sin(t * 2.5) * 0.01;
  return (
    <group position={[0, bob, 0]}>
      <mesh position={[0, 0.12, 0]} material={m.body}>
        <cylinderGeometry args={[0.55, 0.6, 0.32, 6]} />
      </mesh>
      <mesh position={[0, 0.3, -0.05]} material={m.dark}>
        <cylinderGeometry args={[0.36, 0.45, 0.16, 6]} />
      </mesh>
      <mesh position={[0, 0.16, 0.56]} material={m.glow}>
        <boxGeometry args={[0.5, 0.07, 0.06]} />
      </mesh>
      <mesh position={[0, 0.3, 0.1]} material={m.accent}>
        <boxGeometry args={[0.08, 0.05, 0.6]} />
      </mesh>
      {legs.map((l, i) => (
        <group key={i} position={[l.side * 0.5, 0.06 + l.lift, l.row * 0.42]} rotation={[0, l.sweep * l.side, 0]}>
          {/* femur out and up, tibia down to the ground */}
          <group rotation={[0, 0, l.side * -1.0]}>
            <mesh position={[0, -0.22, 0]} material={m.body}>
              <capsuleGeometry args={[0.06, 0.32, 4, 8]} />
            </mesh>
            <group position={[0, -0.42, 0]} rotation={[0, 0, l.side * 1.75]}>
              <mesh position={[0, -0.28, 0]} material={m.accent}>
                <capsuleGeometry args={[0.05, 0.44, 4, 8]} />
              </mesh>
            </group>
          </group>
        </group>
      ))}
    </group>
  );
};

// Stunt buggy: chassis, roll cage, four wheels that roll with real distance.
const Buggy: React.FC<{m: Mats; pose: RacerPose; t: number}> = ({m, pose, t}) => {
  const wheelR = 0.3;
  const spin = -(pose.pos[2] + pose.pos[1] * 0.25) / wheelR;
  const bounce = Math.sin(t * 17 + pose.pos[2]) * 0.02 * Math.min(1, pose.speed / 8);
  return (
    <group>
      <group position={[0, bounce, 0]}>
        <mesh position={[0, 0.0, 0]} material={m.body}>
          <boxGeometry args={[1.05, 0.26, 1.7]} />
        </mesh>
        <mesh position={[0, 0.02, 0.86]} material={m.glow}>
          <boxGeometry args={[0.8, 0.06, 0.04]} />
        </mesh>
        <mesh position={[0, 0.15, -0.2]} material={m.accent}>
          <boxGeometry args={[0.9, 0.06, 0.9]} />
        </mesh>
        {/* roll cage */}
        {[-0.38, 0.38].map((x) =>
          [-0.55, 0.15].map((z) => (
            <mesh key={`${x}${z}`} position={[x, 0.42, z]} material={m.dark}>
              <boxGeometry args={[0.06, 0.55, 0.06]} />
            </mesh>
          )),
        )}
        <mesh position={[0, 0.7, -0.2]} material={m.dark}>
          <boxGeometry args={[0.82, 0.06, 0.8]} />
        </mesh>
        <mesh position={[0, 0.3, -0.85]} material={m.accent}>
          <boxGeometry args={[1.0, 0.05, 0.22]} />
        </mesh>
      </group>
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <group key={`${sx}${sz}`} position={[sx * 0.6, -0.08, sz * 0.62]} rotation={[spin, 0, 0]}>
            <mesh rotation={[0, 0, Math.PI / 2]} material={m.tyre}>
              <cylinderGeometry args={[wheelR, wheelR, 0.24, 14]} />
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]} material={m.accent}>
              <cylinderGeometry args={[wheelR * 0.45, wheelR * 0.45, 0.26, 6]} />
            </mesh>
          </group>
        )),
      )}
    </group>
  );
};

export const Racer: React.FC<{info: RacerInfo; pose: RacerPose; t: number}> = ({info, pose, t}) => {
  const m = useMats(info.color);
  if (pose.state === 3 || pose.pos[1] < -500) return null;
  const f = pose.fall;
  const wheeled = info.archetype === 'buggy';
  const tipped = info.archetype === 'walker' || wheeled;
  // Fall: runners pitch forward and drop; walkers/buggies roll onto their side.
  const pitch = tipped ? 0 : f * 1.35;
  const roll = tipped ? f * (wheeled ? 1.1 : 0.7) : 0;
  const drop = tipped ? f * 0.15 : f * Math.max(0, info.halfH - 0.3);
  return (
    <group position={[pose.pos[0], pose.pos[1] - drop, pose.pos[2]]} rotation={[0, pose.yaw, 0]}>
      <group rotation={[pitch, 0, roll]}>
        {info.archetype === 'sprinter' && <Runner m={m} pose={pose} t={t} />}
        {info.archetype === 'chibi' && <Runner m={m} pose={pose} t={t} chibi />}
        {info.archetype === 'walker' && <Walker m={m} pose={pose} t={t} />}
        {info.archetype === 'buggy' && <Buggy m={m} pose={pose} t={t} />}
      </group>
    </group>
  );
};

// Heavy Titan Boss: armoured giant over the kinematic box (half size 1.6 × 2.6 × 1.4).
export const Titan: React.FC<{pos: [number, number, number]; t: number; lift: number}> = ({pos, t, lift}) => {
  const m = useMats('#ff3b30');
  const swing = Math.sin(t * 1.8) * 0.5;
  return (
    <group position={pos}>
      <mesh position={[0, 0.3, 0]} material={m.body}>
        <boxGeometry args={[3.0, 2.4, 2.2]} />
      </mesh>
      <mesh position={[0, 0.6, 1.12]} material={m.glow}>
        <circleGeometry args={[0.45, 6]} />
      </mesh>
      <mesh position={[0, 2.0, 0]} material={m.dark}>
        <boxGeometry args={[1.5, 1.0, 1.4]} />
      </mesh>
      <mesh position={[0, 2.05, 0.72]} material={m.glow}>
        <boxGeometry args={[1.1, 0.14, 0.05]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 1.85, 1.2, 0]} rotation={[swing * s, 0, s * 0.15]}>
          <mesh position={[0, -1.1, 0]} material={m.body}>
            <boxGeometry args={[0.7, 2.3, 0.8]} />
          </mesh>
          <mesh position={[0, -2.4, 0]} material={m.accent}>
            <boxGeometry args={[0.95, 0.6, 1.0]} />
          </mesh>
        </group>
      ))}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.8, -1.8 + (s > 0 ? lift : 0) * 0.3, 0]} material={m.dark}>
          <boxGeometry args={[0.9, 1.6, 1.1]} />
        </mesh>
      ))}
    </group>
  );
};
