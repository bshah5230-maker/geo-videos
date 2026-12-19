// Stills of the stick-pilot rig: turnaround / pose views in a neutral studio, or standing in the cinematic
// chamber next to a giant set-piece for scale. Design + pose come in as props (from the stories repo).
import React from 'react';
import {AbsoluteFill, type CalculateMetadataFunction} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {StickPilot, type PilotDesign, type Pose} from './StickPilot';
import {CinematicChamber, CineLights, type CineLook} from '../puzzles/CinematicChamber';
import {Fx} from '../show/Show';

export type PilotStillProps = {
  design: PilotDesign;
  pose?: Pose;
  view?: number; // camera azimuth in degrees around the pilot (0 = front)
  scene?: 'studio' | 'chamber';
  palette?: CineLook;
  cam?: {pos: [number, number, number]; target: [number, number, number]; fov: number};
  pilotAt?: [number, number, number];
  pilotYaw?: number;
  ball?: [number, number, number];
  dist?: number; // studio camera distance (m)
  w: number;
  h: number;
};

const Cam: React.FC<{pos: [number, number, number]; target: [number, number, number]; fov: number}> = ({pos, target, fov}) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  camera.position.set(...pos);
  camera.fov = fov;
  camera.near = 0.05;
  camera.far = 400;
  camera.lookAt(...target);
  camera.updateProjectionMatrix();
  return null;
};

const studioFloor = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(256, 256, 10, 256, 256, 256);
  gr.addColorStop(0, '#26355f');
  gr.addColorStop(1, '#0b1430');
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(140,170,255,0.18)';
  g.lineWidth = 2;
  for (const r of [60, 120, 180, 240]) {
    g.beginPath();
    g.arc(256, 256, r, 0, Math.PI * 2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

const DOME = new THREE.MeshPhysicalMaterial({color: '#1597d4', roughness: 0.55, clearcoat: 0.7, clearcoatRoughness: 0.75, specularIntensity: 0.3, sheen: 0.35, sheenColor: new THREE.Color('#9eeeff'), emissive: new THREE.Color('#06415e'), emissiveIntensity: 0.3});
const DOME_RIM = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {col: {value: new THREE.Color('#a8ecff').multiplyScalar(1.5)}},
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalMatrix*normal; vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
  fragmentShader: 'uniform vec3 col; varying vec3 vN; varying vec3 vV; void main(){ float e = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float r = 1.0 - e; gl_FragColor = vec4(clamp(col * pow(r, 4.0), 0.0, 4.0), 1.0); }',
});
const BALL = new THREE.MeshPhysicalMaterial({color: '#d90f1a', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1, emissive: new THREE.Color('#6a0008'), emissiveIntensity: 0.55});

export const PilotStill: React.FC<PilotStillProps> = ({design, pose, view = 0, scene = 'studio', palette, cam, pilotAt = [0, 0, 0], pilotYaw = 0, ball, dist = 3.6, w, h}) => {
  const a = (view * Math.PI) / 180;
  const studioCam = {pos: [Math.sin(a) * dist, 1.15, Math.cos(a) * dist] as [number, number, number], target: [0, 0.98, 0] as [number, number, number], fov: 34};
  const c = cam ?? studioCam;
  return (
    <AbsoluteFill style={{background: scene === 'studio' ? 'radial-gradient(circle at 50% 40%, #22305a 0%, #0a1127 75%)' : '#050b18'}}>
      <ThreeCanvas width={w} height={h} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: scene === 'studio' ? 1.05 : 0.95, alpha: true}}>
        <Cam {...c} />
        {scene === 'studio' ? (
          <>
            <hemisphereLight args={['#c7d8ff', '#0b1022', 0.75]} />
            <directionalLight position={[2.5, 4, 3.5]} intensity={2.3} color="#fff4e8" castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-camera-left={-2} shadow-camera-right={2} shadow-camera-top={3} shadow-camera-bottom={-1} />
            <directionalLight position={[-3, 3, -3]} intensity={1.6} color="#a99bff" />
            <directionalLight position={[3, 1.5, -3]} intensity={0.8} color="#9fe6ff" />
            <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <circleGeometry args={[2.4, 64]} />
              <meshStandardMaterial map={studioFloor} roughness={0.6} />
            </mesh>
          </>
        ) : (
          <>
            <fog attach="fog" args={[palette!.haze, 45, 140]} />
            <CineLights look={palette!} c={[0, 4, 0]} s={9} />
            <directionalLight position={[14, 6, 10]} intensity={1.4} color="#fff4e8" />
            <CinematicChamber look={palette!} cx={0} zBack={-16} W={46} H={26} D={64} />
            <mesh material={DOME} castShadow receiveShadow>
              <sphereGeometry args={[9, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
            <mesh material={DOME_RIM} scale={1.004}>
              <sphereGeometry args={[9, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2]} />
            </mesh>
            {ball && (
              <mesh material={BALL} position={ball} castShadow>
                <sphereGeometry args={[1, 64, 48]} />
              </mesh>
            )}
          </>
        )}
        <StickPilot design={design} pose={pose} position={pilotAt} rotationY={(pilotYaw * Math.PI) / 180} />
        <Fx replay={false} bloom={0.9} threshold={1.0} vignette={0.35} replayVignette={0.4} hdr />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

export const calculatePilotMetadata: CalculateMetadataFunction<PilotStillProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: 1, fps: 30});
