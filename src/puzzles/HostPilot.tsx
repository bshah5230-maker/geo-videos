// A standing host character beside the experiment (stick-pilot rig) with an optional release lever.
// Poses come from keyframes in VIDEO time (timeline `host.keys`), blended smoothly; the face switches
// halfway between two keys. The host only ever triggers the release: his animation never touches the sim.
// Design + poses are props (kept in the private stories repo); this file holds no character design.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {StickPilot, type PilotDesign, type Pose} from '../mascot/StickPilot';

export type HostKey = {t: number; pose: string; lever?: number};
export type HostConfig = {
  design: PilotDesign;
  poses: Record<string, Pose>;
  at: [number, number, number];
  yaw?: number; // degrees, 0 = facing +z
  lever?: {at: [number, number, number]; len?: number; ready?: number; pulled?: number; cableTo?: [number, number, number]; color?: string};
  keys: HostKey[];
};

const D = Math.PI / 180;
const ez = (x: number) => x * x * (3 - 2 * x);

type Num = Record<string, unknown>;
const blend = (a: Num | undefined, b: Num | undefined, u: number): Num => {
  const out: Num = {};
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of keys) {
    const va = a?.[k];
    const vb = b?.[k];
    if (typeof va === 'number' || typeof vb === 'number') out[k] = ((va as number) ?? 0) * (1 - u) + ((vb as number) ?? 0) * u;
    else if ((va && typeof va === 'object') || (vb && typeof vb === 'object')) out[k] = blend(va as Num, vb as Num, u);
    else out[k] = u < 0.5 ? va : vb;
  }
  return out;
};

export const hostStateAt = (cfg: HostConfig, vt: number) => {
  const ks = cfg.keys;
  let i = 0;
  while (i < ks.length - 1 && ks[i + 1].t <= vt) i++;
  const a = ks[i];
  const b = ks[Math.min(ks.length - 1, i + 1)];
  const u = b === a || b.t <= a.t ? 0 : ez(Math.max(0, Math.min(1, (vt - a.t) / (b.t - a.t))));
  const pa = cfg.poses[a.pose] ?? {};
  const pb = cfg.poses[b.pose] ?? {};
  const pose = blend(pa as Num, pb as Num, u) as Pose;
  pose.face = (u < 0.5 ? pa.face : pb.face) ?? 'neutral';
  // a little life: breathing, plus a bounce while excited (animation only)
  const bob = pose.face === 'excited' ? Math.abs(Math.sin(vt * 9)) * 0.12 : Math.sin(vt * 2.4) * 0.008;
  pose.root = {...(pose.root ?? {}), y: (pose.root?.y ?? 0) + bob};
  const lever = (a.lever ?? 0) * (1 - u) + (b.lever ?? a.lever ?? 0) * u;
  return {pose, lever};
};

// head centre in world space for a given pose (for face close-ups): pelvis 0.95 + torso + neck + head r
export const hostHead = (cfg: HostConfig): THREE.Vector3 => new THREE.Vector3(cfg.at[0], cfg.at[1] + 1.66, cfg.at[2]);

export const HostPilot: React.FC<{cfg: HostConfig; vt: number}> = ({cfg, vt}) => {
  const {pose, lever} = hostStateAt(cfg, vt);
  const lv = cfg.lever;
  const m = useMemo(
    () => ({
      base: new THREE.MeshStandardMaterial({color: '#1c2433', roughness: 0.6, metalness: 0.5}),
      stick: new THREE.MeshStandardMaterial({color: '#c9d3e0', roughness: 0.25, metalness: 0.9}),
      grip: new THREE.MeshStandardMaterial({color: lv?.color ?? '#ffb02e', roughness: 0.35, emissive: new THREE.Color(lv?.color ?? '#ffb02e'), emissiveIntensity: 0.35}),
      cable: new THREE.MeshStandardMaterial({color: '#0d1118', roughness: 0.9}),
    }),
    [lv?.color],
  );
  const yaw = (cfg.yaw ?? 0) * D;
  const len = lv?.len ?? 1.1;
  const ang = ((lv?.ready ?? 15) * (1 - lever) + (lv?.pulled ?? -30) * lever) * D;
  const cable = useMemo(() => {
    if (!lv?.cableTo) return null;
    // the lever's cable runs along the floor to the prop it releases (world coords)
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const a = new THREE.Vector3(cfg.at[0] + lv.at[0] * c + lv.at[2] * s, 0.03, cfg.at[2] - lv.at[0] * s + lv.at[2] * c);
    const b = new THREE.Vector3(lv.cableTo[0], 0.03, lv.cableTo[2]);
    const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0, 0.4));
    return new THREE.CatmullRomCurve3([a, mid, b]);
  }, [cfg.at, lv, yaw]);
  return (
    <group>
      <group position={cfg.at} rotation={[0, yaw, 0]}>
        <StickPilot design={cfg.design} pose={pose} />
        {lv && (
          <group position={lv.at}>
            <mesh material={m.base} position={[0, 0.06, 0]} castShadow>
              <boxGeometry args={[0.36, 0.12, 0.3]} />
            </mesh>
            <group position={[0, 0.12, 0]} rotation={[ang, 0, 0]}>
              <mesh material={m.stick} position={[0, len / 2, 0]} castShadow>
                <cylinderGeometry args={[0.025, 0.03, len, 12]} />
              </mesh>
              <mesh material={m.grip} position={[0, len, 0]} castShadow>
                <sphereGeometry args={[0.075, 20, 16]} />
              </mesh>
            </group>
          </group>
        )}
      </group>
      {cable && (
        <mesh material={m.cable}>
          <tubeGeometry args={[cable, 40, 0.025, 8, false]} />
        </mesh>
      )}
    </group>
  );
};
