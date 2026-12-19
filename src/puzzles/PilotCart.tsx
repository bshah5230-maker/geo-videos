// The rider cart: a cart body (the puzzle object, in its own colour) with the stick pilot strapped in.
// Pose comes straight from the simulation (cart + rider are ONE body, rider mass included in the sim).
// The rider's expression/pose is chosen by the sim's own events (lift-off, impact) and never feeds back.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import {StickPilot, type PilotDesign, type Pose} from '../mascot/StickPilot';

export type PilotConfig = {design: PilotDesign; poses: {ride: Pose; air: Pose; after: Pose}; seat?: [number, number, number]};

export const PilotCart: React.FC<{pos: THREE.Vector3; quat: THREE.Quaternion; color: string; pilot: PilotConfig; phase: 'ride' | 'air' | 'after'; t?: number}> = ({pos, quat, color, pilot, phase, t = 0}) => {
  const m = useMemo(
    () => ({
      body: new THREE.MeshPhysicalMaterial({color, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12, emissive: new THREE.Color(color).multiplyScalar(0.12)}),
      bumper: new THREE.MeshStandardMaterial({color: '#2b3140', roughness: 0.85}),
      tyre: new THREE.MeshStandardMaterial({color: '#14161c', roughness: 0.8}),
      hub: new THREE.MeshStandardMaterial({color: '#c7d0dc', roughness: 0.25, metalness: 0.9}),
      seat: new THREE.MeshStandardMaterial({color: '#1d2333', roughness: 0.7}),
      bar: new THREE.MeshStandardMaterial({color: '#d9e2ee', roughness: 0.2, metalness: 0.9}),
    }),
    [color],
  );
  // local frame: +x = direction of travel, +y = away from the track (the cart's up), track surface at y = -0.6
  const seat = pilot.seat ?? [-0.05, -1.12, 0];
  return (
    <group position={pos} quaternion={quat}>
      {/* chassis */}
      <mesh material={m.body} position={[0, -0.3, 0]} castShadow>
        <boxGeometry args={[1.9, 0.3, 1.1]} />
      </mesh>
      {/* nose + tail, rounded */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} material={m.body} position={[sd * 0.92, -0.25, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.2, 0.2, 1.1, 24]} />
        </mesh>
      ))}
      {/* side walls */}
      {[-1, 1].map((sd) => (
        <mesh key={`w${sd}`} material={m.body} position={[0, -0.08, sd * 0.52]} castShadow>
          <boxGeometry args={[1.7, 0.16, 0.08]} />
        </mesh>
      ))}
      {/* soft bumpers all round */}
      {[-1, 1].map((sd) => (
        <mesh key={`b${sd}`} material={m.bumper} position={[sd * 1.14, -0.27, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <capsuleGeometry args={[0.13, 1.0, 6, 14]} />
        </mesh>
      ))}
      {/* seat + back rest */}
      <mesh material={m.seat} position={[-0.15, 0.02, 0]}>
        <boxGeometry args={[0.7, 0.1, 0.8]} />
      </mesh>
      <mesh material={m.seat} position={[-0.55, 0.3, 0]} rotation={[0, 0, 0.15]}>
        <boxGeometry args={[0.12, 0.6, 0.8]} />
      </mesh>
      {/* lap bar */}
      <mesh material={m.bar} position={[0.42, 0.26, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.035, 0.035, 1.0, 12]} />
      </mesh>
      {[-1, 1].map((sd) => (
        <mesh key={`lb${sd}`} material={m.bar} position={[0.42, 0.06, sd * 0.47]}>
          <cylinderGeometry args={[0.03, 0.03, 0.42, 10]} />
        </mesh>
      ))}
      {/* wheels on the track (surface at y = -0.6) */}
      {[-0.65, 0.65].map((x) =>
        [-0.46, 0.46].map((z) => (
          <group key={`${x}${z}`} position={[x, -0.45, z]} rotation={[Math.PI / 2, 0, 0]}>
            <mesh material={m.tyre}>
              <cylinderGeometry args={[0.15, 0.15, 0.12, 24]} />
            </mesh>
            <mesh material={m.hub} position={[0, z > 0 ? 0.065 : -0.065, 0]}>
              <cylinderGeometry args={[0.07, 0.07, 0.02, 16]} />
            </mesh>
          </group>
        )),
      )}
      {/* the rider, strapped in, facing the direction of travel */}
      {/* after a comedic fall: a dizzy head wobble (animation only, layered on top; never touches the physics) */}
      <StickPilot
        design={pilot.design}
        pose={phase === 'after' ? {...pilot.poses.after, head: {...(pilot.poses.after.head ?? {}), z: (pilot.poses.after.head?.z ?? 0) + 10 * Math.sin(t * 7), x: (pilot.poses.after.head?.x ?? 0) + 6 * Math.sin(t * 5 + 1)}, spine: {...(pilot.poses.after.spine ?? {}), z: (pilot.poses.after.spine?.z ?? 0) + 4 * Math.sin(t * 7 + 0.6)}} : pilot.poses[phase]}
        position={seat}
        rotationY={Math.PI / 2}
      />
    </group>
  );
};
