// STUDIO PREVIEW ONLY — live @react-three/rapier physics for poking at an arena layout.
// It is not deterministic and is never used for renders: renders play back sim.json
// (tools/tournaments/simulate.mjs). Register as "TournamentLivePreview" in Remotion Studio.
import React from 'react';
import {ThreeCanvas} from '@remotion/three';
import {useFrame} from '@react-three/fiber';
import {CapsuleCollider, CuboidCollider, Physics, RapierRigidBody, RigidBody} from '@react-three/rapier';
import {AbsoluteFill, useVideoConfig} from 'remotion';

const Runner: React.FC<{x: number; color: string; speed: number}> = ({x, color, speed}) => {
  const ref = React.useRef<RapierRigidBody>(null);
  useFrame(() => {
    const b = ref.current;
    if (!b) return;
    const v = b.linvel();
    b.applyImpulse({x: 0, y: 0, z: (speed - v.z) * 0.6}, true);
  });
  return (
    <RigidBody ref={ref} position={[x, 1, 0]} colliders={false} enabledRotations={[false, false, false]}>
      <CapsuleCollider args={[0.5, 0.3]} friction={0} />
      <mesh>
        <capsuleGeometry args={[0.3, 1.0, 4, 8]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
      </mesh>
    </RigidBody>
  );
};

const Pendulum: React.FC<{z: number; phase: number}> = ({z, phase}) => {
  const ref = React.useRef<RapierRigidBody>(null);
  useFrame(({clock}) => {
    const a = 1.08 * Math.sin((2 * Math.PI * clock.elapsedTime) / 3 + phase);
    ref.current?.setNextKinematicRotation({x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2)});
  });
  return (
    <RigidBody ref={ref} type="kinematicPosition" position={[0, 10.5, z]} colliders={false}>
      <CuboidCollider args={[1.5, 1.5, 1.35]} position={[0, -9, 0]} />
      <mesh position={[0, -9, 0]}>
        <boxGeometry args={[3, 3, 2.7]} />
        <meshStandardMaterial color="#ff2bd6" />
      </mesh>
    </RigidBody>
  );
};

export const TournamentLivePreview: React.FC = () => {
  const {width, height} = useVideoConfig();
  return (
    <AbsoluteFill style={{background: '#070912'}}>
      <ThreeCanvas width={width} height={height} camera={{fov: 55, position: [14, 10, -8]}} onCreated={({camera}) => camera.lookAt(0, 0, 20)}>
        <ambientLight intensity={0.6} />
        <directionalLight position={[10, 30, -10]} intensity={1.2} />
        <Physics gravity={[0, -9.81, 0]}>
          <RigidBody type="fixed" colliders={false}>
            <CuboidCollider args={[9, 0.5, 60]} position={[0, -0.5, 50]} />
            <mesh position={[0, -0.5, 50]}>
              <boxGeometry args={[18, 1, 120]} />
              <meshStandardMaterial color="#10131f" />
            </mesh>
          </RigidBody>
          {[-6, -2, 2, 6].map((x, i) => (
            <Runner key={x} x={x} color={['#ff4d6d', '#90e0ef', '#c77dff', '#e63946'][i]} speed={[10.5, 8.6, 7.2, 13][i]} />
          ))}
          <Pendulum z={40} phase={0} />
          <Pendulum z={52} phase={2.1} />
        </Physics>
      </ThreeCanvas>
      <div style={{position: 'absolute', top: 20, left: 24, color: '#fff', fontFamily: 'sans-serif', fontSize: 22, opacity: 0.8}}>
        Live preview (Studio only, not deterministic — renders use sim.json)
      </div>
    </AbsoluteFill>
  );
};
