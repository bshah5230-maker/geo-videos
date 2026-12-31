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
};

export const hostHead = (cfg: HostConfig): THREE.Vector3 => new THREE.Vector3(cfg.at[0], cfg.at[1] + 1.6, cfg.at[2]);

export const HostPilot: React.FC<{cfg: HostConfig; vt: number; world: World; hidden?: boolean}> = ({cfg, vt, world, hidden}) => {
  const ms = motionAt(cfg, world, vt);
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
        <ToonPilot design={cfg.design} position={ms.rootPos} rotationY={ms.rootYaw} joints={ms.joints} pelvisPos={ms.pelvisPos} face={{a: ms.live.a, b: ms.live.b, u: ms.live.u, look: ms.live.look, blink: ms.live.blink, t: vt}} hands={ms.hands as {L: HandShape; R: HandShape}} squash={ms.squash} shoulderLift={ms.shoulderLift} bare={[!!(cfg.bare?.L && vt >= cfg.bare.L[0] && vt < cfg.bare.L[1]), !!(cfg.bare?.R && vt >= cfg.bare.R[0] && vt < cfg.bare.R[1])]} />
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
