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
type SetItem = {kind: 'box' | 'bucket'; size: number[]; pos: V3; rot?: V3; color: string; hideAfter?: number};
// a test set: simple props + a ball moved along a precomputed track ([t, x, y, z] rows, from real equations of motion)
export type HostSet = {items: SetItem[]; ball?: {r: number; color: string; stripe?: string; track: number[][]}};
export type HostClipProps = {set?: HostSet; t0?: number; dome?: {r: number; at: V3}; cfg: HostConfig; cam: {pos: V3; target: V3; fov: number}; cam2?: {pos: V3; target: V3; fov: number}; seconds: number; w: number; h: number; floor?: string; wall?: string};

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

export const HostClip: React.FC<HostClipProps> = ({cfg, cam, cam2, seconds, w, h, floor = '#123c40', wall = '#0d3438', t0 = 0, dome, set}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = frame / fps + t0;
  const tc = frame / fps;
  const u = cam2 ? (tc / seconds) ** 2 * (3 - (2 * tc) / seconds) : 0;
  const L = (a: V3, b: V3): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  const c = cam2 ? {pos: L(cam.pos, cam2.pos), target: L(cam.target, cam2.target), fov: cam.fov + (cam2.fov - cam.fov) * u} : cam;
  const ballAt = (tt: number): THREE.Vector3 | null => {
    const tr = set?.ball?.track;
    if (!tr || !tr.length) return null;
    let i = 0;
    while (i < tr.length - 2 && tr[i + 1][0] <= tt) i++;
    const a = tr[i];
    const b = tr[Math.min(tr.length - 1, i + 1)];
    const u = b[0] > a[0] ? Math.max(0, Math.min(1, (tt - a[0]) / (b[0] - a[0]))) : 0;
    return new THREE.Vector3(a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u);
  };
  const world = {camAt: () => ({pos: new THREE.Vector3(...c.pos), target: new THREE.Vector3(...c.target), fov: c.fov}), objAt: (_k: string, tt: number) => ballAt(tt)};
  const bp = ballAt(t);
  return (
    <AbsoluteFill style={{background: '#06191c'}}>
      <ThreeCanvas width={w} height={h} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.0}}>
        <Cam {...c} />
        <hemisphereLight args={['#bfe6e8', '#0b1a1c', 0.8]} />
        <directionalLight position={[cfg.at[0] + 3, 5, cfg.at[2] + 4]} intensity={2.4} color="#fff0dc" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-camera-left={-3} shadow-camera-right={3} shadow-camera-top={3} shadow-camera-bottom={-1} />
        <directionalLight position={[cfg.at[0] - 4, 3, cfg.at[2] - 3]} intensity={1.4} color="#ffb35c" />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cfg.at[0], 0, cfg.at[2]]} receiveShadow>
          <planeGeometry args={[80, 80]} />
          <meshStandardMaterial color={floor} roughness={0.7} />
        </mesh>
        <mesh position={[cfg.at[0], 14, cfg.at[2] - (dome ? 22 : 4)]}>
          <planeGeometry args={[80, 30]} />
          <meshStandardMaterial color={wall} roughness={0.8} />
        </mesh>
        {dome && (
          <mesh position={dome.at} castShadow receiveShadow>
            <sphereGeometry args={[dome.r, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshPhysicalMaterial color="#1597d4" roughness={0.5} clearcoat={0.7} emissive="#06415e" emissiveIntensity={0.3} />
          </mesh>
        )}
        {set?.items.map((it, i) =>
          it.hideAfter !== undefined && t > it.hideAfter ? null : it.kind === 'bucket' ? (
            <group key={i} position={it.pos}>
              <mesh castShadow receiveShadow position={[0, it.size[1] / 2, 0]}>
                <cylinderGeometry args={[it.size[0], it.size[0] * 0.85, it.size[1], 40, 1, true]} />
                <meshStandardMaterial color={it.color} roughness={0.45} side={THREE.DoubleSide} />
              </mesh>
              <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                <circleGeometry args={[it.size[0] * 0.85, 40]} />
                <meshStandardMaterial color={it.color} roughness={0.6} />
              </mesh>
            </group>
          ) : (
            <mesh key={i} position={it.pos} rotation={it.rot ?? [0, 0, 0]} castShadow receiveShadow>
              <boxGeometry args={it.size as V3} />
              <meshStandardMaterial color={it.color} roughness={0.5} />
            </mesh>
          ),
        )}
        {set?.ball && bp && (
          <group position={bp} rotation={[bp.z / set.ball.r, 0, -bp.x / set.ball.r]}>
            <mesh castShadow>
              <sphereGeometry args={[set.ball.r, 32, 24]} />
              <meshStandardMaterial color={set.ball.color} roughness={0.35} />
            </mesh>
            {/* stripe ring: shows the roll */}
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <torusGeometry args={[set.ball.r * 1.002, set.ball.r * 0.16, 8, 40]} />
              <meshStandardMaterial color={set.ball.stripe ?? '#26324a'} roughness={0.4} />
            </mesh>
          </group>
        )}
        <HostPilot cfg={cfg} vt={t} world={world} />
        <Fx replay={false} bloom={0.6} threshold={1.0} vignette={0.3} replayVignette={0.4} hdr />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

export const calculateHostClipMetadata: CalculateMetadataFunction<HostClipProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: Math.round(props.seconds * 30), fps: 30});
