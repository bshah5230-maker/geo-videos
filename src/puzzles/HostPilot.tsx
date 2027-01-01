// A standing host character beside the experiment (stick rig) with an optional release lever.
// All movement comes from ../mascot/motion (pure function of video time): idle, gestures with anticipation and
// overshoot, look-at, foot/hand IK, steps, spring follow-through, live face. The host only ever triggers the
// release: his animation never touches the simulation. Design + poses are props (kept outside this repo).
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {StickPilot, type PilotDesign} from '../mascot/StickPilot';
import {ToonPilot, type HandShape} from '../mascot/ToonPilot';
import {motionAt, type MotionConfig, type World} from '../mascot/motion';

export type HostConfig = MotionConfig & {
  design: PilotDesign;
  lever?: MotionConfig['lever'] & {cableTo?: [number, number, number]; color?: string};
  bare?: {L?: [number, number]; R?: [number, number]}; // time windows (s) when that foot has no boot on
  // baked motion: every joint sampled by an external planner (foot planting, contacts, collisions solved there).
  // When present it replaces the procedural body (no idle layers at all); face, blinks and look still come from keys.
  // q: joint quaternions [x,y,z,w] in BAKED_JOINTS order; r: root position; y: root yaw (rad); p: pelvis (root-local);
  // legsOnly: the bake drives root, pelvis and legs (or the joints named in parts); the rest and the face come from the (quiet) pose keys
  // b: breath (-1..1, moves only the chest); s: squash; h: hand shapes [L, R]; e: eye look [x, y]; k: blink 0..1; fc: face name
  baked?: {fps: number; t0: number; legsOnly?: boolean; parts?: string[]; f: {r: [number, number, number]; y: number; p: [number, number, number]; q: number[][]; b?: number; s?: number; h?: [string, string]; e?: [number, number]; k?: number; fc?: string}[]};
};
export const BAKED_JOINTS = ['pelvis', 'spine', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR', 'pack'] as const;
const bakedAt = (bk: NonNullable<HostConfig['baked']>, t: number) => {
  const x = Math.max(0, Math.min(bk.f.length - 1, (t - bk.t0) * bk.fps));
  const i = Math.floor(x), u = x - i, a = bk.f[i], b = bk.f[Math.min(bk.f.length - 1, i + 1)];
  const L = (p: number[], q: number[]) => p.map((v, k) => v + (q[k] - v) * u) as [number, number, number];
  const joints: Record<string, THREE.Quaternion> = {};
  BAKED_JOINTS.forEach((n, k) => { joints[n] = new THREE.Quaternion(...(a.q[k] as [number, number, number, number])).slerp(new THREE.Quaternion(...(b.q[k] as [number, number, number, number])), u); });
  let dy = b.y - a.y; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  return {joints, rootPos: L(a.r, b.r), rootYaw: a.y + dy * u, pelvisPos: L(a.p, b.p), breath: (a.b ?? 0) + ((b.b ?? 0) - (a.b ?? 0)) * u, squash: (a.s ?? 1) + ((b.s ?? 1) - (a.s ?? 1)) * u, hands: (u < 0.5 ? a.h : b.h) ?? ['open', 'open'], eye: a.e && b.e ? [a.e[0] + (b.e[0] - a.e[0]) * u, a.e[1] + (b.e[1] - a.e[1]) * u] as [number, number] : undefined, blink: a.k !== undefined ? (a.k + ((b.k ?? a.k) - a.k) * u) : undefined, face: u < 0.5 ? a.fc : b.fc};
};

export const hostHead = (cfg: HostConfig): THREE.Vector3 => new THREE.Vector3(cfg.at[0], cfg.at[1] + 1.6, cfg.at[2]);

export const HostPilot: React.FC<{cfg: HostConfig; vt: number; world: World; hidden?: boolean}> = ({cfg, vt, world, hidden}) => {
  const ms0 = motionAt(cfg, world, vt);
  const bk = cfg.baked ? bakedAt(cfg.baked, vt) : null;
  const LEGS = ['pelvis', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
  const OWN = cfg.baked?.parts ?? LEGS;   // (legsOnly: these joints come from the bake, the rest from the pose keys)
  const jj = bk && cfg.baked?.legsOnly ? {...ms0.joints, ...Object.fromEntries(OWN.map((n) => [n, bk.joints[n]]))} : bk?.joints;
  const ms = bk ? {...ms0, joints: jj as typeof ms0.joints, rootPos: bk.rootPos, rootYaw: bk.rootYaw, pelvisPos: bk.pelvisPos, squash: bk.squash, hands: cfg.baked?.legsOnly ? ms0.hands : {L: bk.hands[0], R: bk.hands[1]}, shoulderLift: cfg.baked?.legsOnly && !OWN.includes('shoulderL') ? ms0.shoulderLift : [0, 0] as [number, number], live: cfg.baked?.legsOnly ? ms0.live :  {...ms0.live, ...(bk.eye ? {look: bk.eye} : {}), ...(bk.blink !== undefined ? {blink: bk.blink} : {}), ...(bk.face ? {a: bk.face as typeof ms0.live.a, b: bk.face as typeof ms0.live.b, u: 0} : {})}} : ms0;
  const lv = cfg.lever;
  const m = useMemo(
    () => ({
      base: new THREE.MeshStandardMaterial({color: '#1c2433', roughness: 0.6, metalness: 0.5}),
      stick: new THREE.MeshStandardMaterial({color: '#8d99a8', roughness: 0.55, metalness: 0.6}),
      grip: new THREE.MeshStandardMaterial({color: lv?.color ?? '#ffb02e', roughness: 0.35, emissive: new THREE.Color(lv?.color ?? '#ffb02e'), emissiveIntensity: 0.35}),
      cable: new THREE.MeshStandardMaterial({color: '#0d1118', roughness: 0.9}),
    }),
    [lv?.color],
  );
  const yaw0 = ((cfg.yaw ?? 0) * Math.PI) / 180;
  const len = lv?.len ?? 1.1;
  const ang = (((lv?.ready ?? 15) * (1 - ms.lever) + (lv?.pulled ?? -30) * ms.lever) * Math.PI) / 180;
  const cable = useMemo(() => {
    if (!lv?.cableTo) return null;
    const a = new THREE.Vector3(lv.at[0], 0.03, lv.at[2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw0).add(new THREE.Vector3(cfg.at[0], 0, cfg.at[2]));
    const b = new THREE.Vector3(lv.cableTo[0], 0.03, lv.cableTo[2]);
    const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0, 0.4));
    return new THREE.CatmullRomCurve3([a, mid, b]);
  }, [cfg.at, lv, yaw0]);
  return (
    <group>
      {hidden ? null : cfg.model === 'toon' ? (
        <ToonPilot design={cfg.design} position={ms.rootPos} rotationY={ms.rootYaw} joints={ms.joints} pelvisPos={ms.pelvisPos} face={{a: ms.live.a, b: ms.live.b, u: ms.live.u, look: ms.live.look, blink: ms.live.blink, t: vt}} hands={ms.hands as {L: HandShape; R: HandShape}} squash={ms.squash} shoulderLift={ms.shoulderLift} breath={bk?.breath ?? 0} bare={[!!(cfg.bare?.L && vt >= cfg.bare.L[0] && vt < cfg.bare.L[1]), !!(cfg.bare?.R && vt >= cfg.bare.R[0] && vt < cfg.bare.R[1])]} />
      ) : (
      <StickPilot design={cfg.design} position={ms.rootPos} rotationY={ms.rootYaw} joints={ms.joints} pelvisPos={ms.pelvisPos} live={ms.live} shoulderLift={ms.shoulderLift} pose={{face: ms.live.u < 0.5 ? ms.live.a : ms.live.b, armL: {thumb: ms.thumbs.L}, armR: {thumb: ms.thumbs.R}, legL: {boot: !(cfg.bare?.L && vt >= cfg.bare.L[0] && vt < cfg.bare.L[1])}, legR: {boot: !(cfg.bare?.R && vt >= cfg.bare.R[0] && vt < cfg.bare.R[1])}}} />
      )}
      {lv && (
        <group position={cfg.at} rotation={[0, yaw0, 0]}>
          <group position={lv.at}>
            <mesh material={m.base} position={[0, (lv.height ?? 0.12) / 2, 0]} castShadow>
              <boxGeometry args={[(lv.height ?? 0.12) > 0.3 ? 0.26 : 0.36, lv.height ?? 0.12, (lv.height ?? 0.12) > 0.3 ? 0.26 : 0.3]} />
            </mesh>
            <group position={[0, lv.height ?? 0.12, 0]} rotation={[ang, 0, 0]}>
              <mesh material={m.stick} position={[0, len / 2, 0]} castShadow>
                <cylinderGeometry args={[0.025, 0.03, len, 12]} />
              </mesh>
              <mesh material={m.grip} position={[0, len, 0]} castShadow>
                <sphereGeometry args={[0.065, 20, 16]} />
              </mesh>
            </group>
          </group>
        </group>
      )}
      {cable && (
        <mesh material={m.cable}>
          <tubeGeometry args={[cable, 40, 0.025, 8, false]} />
        </mesh>
      )}
    </group>
  );
};
