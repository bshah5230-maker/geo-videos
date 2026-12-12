// Dev composition: every body sprinting side by side (checks retargeting and materials).
import React, {useMemo} from 'react';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {AbsoluteFill, useCurrentFrame, useVideoConfig} from 'remotion';
import {AthleteRig, BODIES, ClipId, useLibrary} from './assets';

const Cam: React.FC = () => {
  const camera = useThree((s) => s.camera);
  camera.position.set(0, 1.3, 4.2);
  camera.lookAt(0, 1.0, 0);
  return null;
};

export const ShowLab: React.FC<{clip?: ClipId}> = ({clip = 'Sprint_Loop'}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const lib = useLibrary();
  const rigs = useMemo(() => (lib ? BODIES.map((b) => new AthleteRig(lib[b])) : []), [lib]);
  if (!lib) return null;
  const t = frame / fps;
  rigs.forEach((r, i) => {
    const d = r.actions[clip].getClip().duration;
    r.pose([{clip, time: t % d, weight: 1}]);
    r.root.position.set((i - 1) * 1.15, 0, -Math.abs(i - 1) * 0.0);
    r.root.visible = i < 3;
    r.root.rotation.y = 0.5;
  });
  return (
    <AbsoluteFill style={{background: '#9cc8ee'}}>
      <ThreeCanvas width={width} height={height} camera={{fov: 40}} shadows gl={{antialias: true, toneMapping: THREE.ACESFilmicToneMapping}}>
        <Cam />
        <hemisphereLight args={['#ffffff', '#8a7a6a', 1.2]} />
        <directionalLight position={[5, 10, 6]} intensity={2.2} castShadow />
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[40, 40]} />
          <meshStandardMaterial color="#c8643c" />
        </mesh>
        {rigs.map((r, i) => (
          <primitive key={i} object={r.root} />
        ))}
      </ThreeCanvas>
    </AbsoluteFill>
  );
};
