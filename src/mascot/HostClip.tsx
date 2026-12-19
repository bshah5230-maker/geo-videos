// Short test clips of the host rig (motion review): a lit studio floor, the host with its lever, one camera.
// Design, poses and keys come in as props (from the stories repo).
import React from 'react';
import {AbsoluteFill, useCurrentFrame, useVideoConfig, type CalculateMetadataFunction} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {HostPilot, type HostConfig} from '../puzzles/HostPilot';
import {Fx} from '../show/Show';

type V3 = [number, number, number];
export type HostClipProps = {cfg: HostConfig; cam: {pos: V3; target: V3; fov: number}; cam2?: {pos: V3; target: V3; fov: number}; seconds: number; w: number; h: number; floor?: string; wall?: string};

const Cam: React.FC<{pos: V3; target: V3; fov: number}> = ({pos, target, fov}) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  camera.position.set(...pos);
  camera.fov = fov;
  camera.near = 0.05;
  camera.far = 200;
  camera.lookAt(...target);
  camera.updateProjectionMatrix();
  return null;
};

export const HostClip: React.FC<HostClipProps> = ({cfg, cam, cam2, seconds, w, h, floor = '#123c40', wall = '#0d3438'}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = frame / fps;
  const u = cam2 ? (t / seconds) ** 2 * (3 - (2 * t) / seconds) : 0;
  const L = (a: V3, b: V3): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  const c = cam2 ? {pos: L(cam.pos, cam2.pos), target: L(cam.target, cam2.target), fov: cam.fov + (cam2.fov - cam.fov) * u} : cam;
  const world = {camAt: () => ({pos: new THREE.Vector3(...c.pos), target: new THREE.Vector3(...c.target), fov: c.fov})};
  return (
    <AbsoluteFill style={{background: '#06191c'}}>
      <ThreeCanvas width={w} height={h} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.0}}>
        <Cam {...c} />
        <hemisphereLight args={['#bfe6e8', '#0b1a1c', 0.8]} />
        <directionalLight position={[cfg.at[0] + 3, 5, cfg.at[2] + 4]} intensity={2.4} color="#fff0dc" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-camera-left={-3} shadow-camera-right={3} shadow-camera-top={3} shadow-camera-bottom={-1} />
        <directionalLight position={[cfg.at[0] - 4, 3, cfg.at[2] - 3]} intensity={1.4} color="#ffb35c" />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cfg.at[0], 0, cfg.at[2]]} receiveShadow>
          <planeGeometry args={[30, 30]} />
          <meshStandardMaterial color={floor} roughness={0.7} />
        </mesh>
        <mesh position={[cfg.at[0], 4, cfg.at[2] - 4]}>
          <planeGeometry args={[30, 10]} />
          <meshStandardMaterial color={wall} roughness={0.8} />
        </mesh>
        <HostPilot cfg={cfg} vt={t} world={world} />
        <Fx replay={false} bloom={0.6} threshold={1.0} vignette={0.3} replayVignette={0.4} hdr />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

export const calculateHostClipMetadata: CalculateMetadataFunction<HostClipProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: Math.round(props.seconds * 30), fps: 30});
