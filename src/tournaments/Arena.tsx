// Arena dressing per theme plus the moving obstacles, posed from recorded transforms.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {ActInfo, ObjectInfo, V3} from './types';
import {Titan} from './Racers';

const THEMES: Record<string, {bg: string; fog: [number, number]; track: string; edge: string; line: string}> = {
  neon: {bg: '#070912', fog: [60, 260], track: '#10131f', edge: '#ff2bd6', line: '#2de2ff'},
  canyon: {bg: '#2a1a14', fog: [50, 220], track: '#8a5a3c', edge: '#c47a3a', line: '#e0a060'},
  ice: {bg: '#050b16', fog: [45, 200], track: '#a9e6ff', edge: '#5ff2ff', line: '#e6fbff'},
  boss: {bg: '#0c0607', fog: [40, 190], track: '#3a3f48', edge: '#ff3b30', line: '#ffb703'},
};
export const themeOf = (a: ActInfo) => THEMES[a.theme] ?? THEMES.neon;

const quatTo = (q: [number, number, number, number]) => new THREE.Quaternion(q[0], q[1], q[2], q[3]);

const checker = () => {
  const n = 16;
  const data = new Uint8Array(n * 2 * 4);
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < n; x++) {
      const v = (x + y) % 2 ? 255 : 20;
      data.set([v, v, v, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, 2);
  t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};

export const Arena: React.FC<{act: ActInfo}> = ({act}) => {
  const th = themeOf(act);
  const ar = act.arena;
  const q = quatTo(ar.q);
  const mats = useMemo(
    () => ({
      track: new THREE.MeshStandardMaterial({
        color: th.track,
        roughness: act.theme === 'ice' ? 0.08 : act.theme === 'boss' ? 0.5 : 0.85,
        metalness: act.theme === 'boss' ? 0.7 : act.theme === 'ice' ? 0.1 : 0.0,
        transparent: act.theme === 'ice',
        opacity: act.theme === 'ice' ? 0.82 : 1,
        emissive: act.theme === 'ice' ? '#1b6a88' : '#000000',
        emissiveIntensity: act.theme === 'ice' ? 0.35 : 0,
      }),
      edge: new THREE.MeshStandardMaterial({color: th.edge, emissive: th.edge, emissiveIntensity: 2.0, toneMapped: false}),
      line: new THREE.MeshStandardMaterial({color: th.line, emissive: th.line, emissiveIntensity: 1.1, toneMapped: false}),
      wall: new THREE.MeshStandardMaterial({color: '#5e3b28', roughness: 0.95}),
      rock: new THREE.MeshStandardMaterial({color: '#6e4a33', roughness: 0.9, flatShading: true}),
      stand: new THREE.MeshStandardMaterial({color: '#141826', roughness: 0.8}),
      pylon: new THREE.MeshStandardMaterial({color: '#203047', metalness: 0.6, roughness: 0.4}),
      checker: new THREE.MeshBasicMaterial({map: checker(), side: THREE.DoubleSide}),
    }),
    [act.theme, th],
  );
  // Points along the track in world space.
  const at = (x: number, z: number, h = 0): V3 => [
    ar.origin[0] + x,
    ar.origin[1] + ar.fwd[1] * z + ar.up[1] * h,
    ar.origin[2] + ar.fwd[2] * z + ar.up[2] * h,
  ];
  const w = ar.width;
  const L = ar.length;
  const along = (z: number, h: number, x: number) => at(x, z, h);
  const marks = [];
  for (let z = 0; z <= L; z += 25) marks.push(z);

  return (
    <group>
      {ar.statics.map((s, i) => {
        if (s.hidden) return null;
        const quat = quatTo(s.rot);
        if (s.kind === 'track')
          return (
            <mesh key={i} position={s.pos} quaternion={quat} material={mats.track}>
              <boxGeometry args={s.size} />
            </mesh>
          );
        if (s.kind === 'wall')
          return (
            <mesh key={i} position={s.pos} quaternion={quat} material={mats.wall}>
              <boxGeometry args={s.size} />
            </mesh>
          );
        if (s.kind === 'rock')
          return (
            <mesh key={i} position={s.pos} quaternion={quat} rotation={[s.seed ?? 0, (s.seed ?? 0) * 1.7, 0]} material={mats.rock} scale={s.size[0] / 2}>
              <dodecahedronGeometry args={[1, 0]} />
            </mesh>
          );
        return null;
      })}
      {/* Edge light rails */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={along(L / 2 - 6, 0.04, sd * (w / 2 - 0.08))} quaternion={q} material={mats.edge}>
          <boxGeometry args={[0.12, 0.06, L + 12]} />
        </mesh>
      ))}
      {/* Distance marks every 25 m and the start line */}
      {marks.map((z) => (
        <mesh key={z} position={along(z, 0.02, 0)} quaternion={q} material={z === 0 ? mats.edge : mats.line}>
          <boxGeometry args={[w - 0.4, 0.03, z === 0 ? 0.3 : 0.12]} />
        </mesh>
      ))}
      {act.theme === 'neon' && (
        <>
          {[-6, -3, 0, 3, 6].map((x) => (
            <mesh key={x} position={along(L / 2, 0.015, x)} quaternion={q} material={mats.line}>
              <boxGeometry args={[0.05, 0.02, L]} />
            </mesh>
          ))}
          {[-1, 1].map((sd) => (
            <group key={sd}>
              <mesh position={at(sd * (w / 2 + 16), L / 2, 5)} material={mats.stand}>
                <boxGeometry args={[14, 12, L + 40]} />
              </mesh>
              {[2, 5, 8].map((h) => (
                <mesh key={h} position={at(sd * (w / 2 + 8.9), L / 2, h)} material={h === 5 ? mats.edge : mats.line}>
                  <boxGeometry args={[0.15, 0.15, L + 40]} />
                </mesh>
              ))}
            </group>
          ))}
        </>
      )}
      {act.theme === 'ice' &&
        [10, 45, 80, 115, 150, 185].map((z) => (
          <mesh key={z} position={at(0, z, -16)} material={mats.pylon}>
            <cylinderGeometry args={[0.6, 1.2, 30, 8]} />
          </mesh>
        ))}
      {act.theme === 'boss' &&
        [...Array(40)].map((_, i) => (
          <mesh key={i} position={along(i * 4 - 4, 0.012, 0)} quaternion={q} material={mats.line}>
            <boxGeometry args={[w - 1, 0.01, 0.05]} />
          </mesh>
        ))}
      {ar.finishZ !== null && (
        <group>
          {[-1, 1].map((sd) => (
            <mesh key={sd} position={at(sd * (w / 2 + 0.4), ar.finishZ!, 2.6)} material={mats.edge}>
              <boxGeometry args={[0.35, 5.2, 0.35]} />
            </mesh>
          ))}
          <mesh position={at(0, ar.finishZ!, 5.0)} material={mats.edge}>
            <boxGeometry args={[w + 1.2, 0.4, 0.4]} />
          </mesh>
          <mesh position={at(0, ar.finishZ!, 4.3)} material={mats.checker}>
            <planeGeometry args={[w + 0.4, 0.9]} />
          </mesh>
          <mesh position={at(0, ar.finishZ!, 0.03)} rotation={[-Math.PI / 2, 0, 0]} material={mats.checker}>
            <planeGeometry args={[w, 0.8]} />
          </mesh>
        </group>
      )}
    </group>
  );
};

export const Obstacle: React.FC<{info: ObjectInfo; pos: V3; quat: [number, number, number, number]; t: number; theme: string}> = ({info, pos, quat, t, theme}) => {
  const q = quatTo(quat);
  const mats = useMemo(
    () => ({
      metal: new THREE.MeshStandardMaterial({color: '#5a6278', metalness: 0.6, roughness: 0.35}),
      glowM: new THREE.MeshStandardMaterial({color: '#ff2bd6', emissive: '#ff2bd6', emissiveIntensity: 1.8, toneMapped: false}),
      glowC: new THREE.MeshStandardMaterial({color: '#4ff0ff', emissive: '#4ff0ff', emissiveIntensity: 1.6, toneMapped: false}),
      glowR: new THREE.MeshStandardMaterial({color: '#ff3b30', emissive: '#ff3b30', emissiveIntensity: 2.0, toneMapped: false}),
      hurdle: new THREE.MeshStandardMaterial({color: '#e8ecf5', emissive: '#2de2ff', emissiveIntensity: 0.25, roughness: 0.4}),
      rock: new THREE.MeshStandardMaterial({color: '#7a5238', roughness: 0.95, flatShading: true}),
    }),
    [],
  );
  if (pos[1] < -400) return null;
  const [dx, dy, dz] = info.dims;
  switch (info.kind) {
    case 'hurdle':
      return (
        <group position={pos} quaternion={q}>
          <mesh material={mats.hurdle}>
            <boxGeometry args={[dx, dy, dz]} />
          </mesh>
          <mesh position={[0, dy / 2 - 0.05, 0]} material={mats.glowM}>
            <boxGeometry args={[dx, 0.06, dz + 0.02]} />
          </mesh>
        </group>
      );
    case 'pendulum':
      // Body origin is the pivot; the head hangs `dims[1]` below it.
      return (
        <group position={pos} quaternion={q}>
          <mesh position={[0, -dy / 2, 0]} material={mats.metal}>
            <cylinderGeometry args={[0.12, 0.12, dy, 8]} />
          </mesh>
          <mesh position={[0, -dy, 0]} material={mats.metal}>
            <boxGeometry args={[dx, dx, dz]} />
          </mesh>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * (dx / 2 + 0.01), -dy, 0]} material={mats.glowM}>
              <boxGeometry args={[0.04, dx * 0.85, dz * 0.85]} />
            </mesh>
          ))}
          <mesh material={mats.glowM}>
            <sphereGeometry args={[0.35, 12, 8]} />
          </mesh>
        </group>
      );
    case 'bumper':
      return (
        <group position={pos} quaternion={q}>
          <mesh material={mats.metal}>
            <boxGeometry args={[dx, dy, dz]} />
          </mesh>
          <mesh position={[0, 0, 0]} material={mats.glowC}>
            <boxGeometry args={[dx + 0.04, 0.12, dz + 0.04]} />
          </mesh>
        </group>
      );
    case 'sweeper':
      return (
        <group position={pos} quaternion={q}>
          <mesh material={mats.glowR}>
            <boxGeometry args={[dx, dy, dz]} />
          </mesh>
          <mesh position={[0, -0.6, 0]} material={mats.metal}>
            <cylinderGeometry args={[0.3, 0.45, 1.4, 10]} />
          </mesh>
        </group>
      );
    case 'boss':
      return <Titan pos={pos} t={t} lift={0} />;
    case 'boulder':
      return (
        <mesh position={pos} quaternion={q} material={mats.rock} scale={dx / 2}>
          <dodecahedronGeometry args={[1, 1]} />
        </mesh>
      );
    default:
      return null;
  }
};

export {THEMES};
export type {V3};
export const themeName = (theme: string) => theme;
