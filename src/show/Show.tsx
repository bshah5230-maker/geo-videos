// Sports-show playback (e.g. AGELESS OPEN). Everything is a pure function of video time:
// analytic choreography → retargeted CC0 animations → GSAP camera → broadcast overlay.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import {Bloom, EffectComposer, Vignette} from '@react-three/postprocessing';
import * as THREE from 'three';
import gsap from 'gsap';
import {AbsoluteFill, CalculateMetadataFunction, continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import '@fontsource/anton/400.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/900.css';
import {useLibrary} from './assets';
import {Athlete, makeAthlete, poseAthlete} from './Athletes';
import {buildChoreo, Choreo, laneX, simTime} from './choreo';
import {Stadium} from './Stadium';
import {Broadcast} from './Broadcast';
import type {ShowConfig} from './types';

export type ShowProps = {data: string; fps: number; durationSec: number; fx?: boolean};

export const calculateShowMetadata: CalculateMetadataFunction<ShowProps> = ({props}) => ({
  fps: props.fps,
  durationInFrames: Math.round(props.durationSec * props.fps),
  width: 1920,
  height: 1080,
});

const useConfig = (folder: string) => {
  const [c, setC] = useState<ShowConfig | null>(null);
  const [h] = useState(() => delayRender('show config'));
  useEffect(() => {
    fetch(staticFile(`show/${folder}/show.json`))
      .then((r) => r.json())
      .then((j) => {
        setC(j);
        continueRender(h);
      });
  }, [folder, h]);
  return c;
};

// --- camera ------------------------------------------------------------------------------
type V3 = [number, number, number];
export interface CamState {
  pos: V3;
  target: V3;
  fov: number;
}
const KINDS = ['hook', 'crane', 'front', 'side', 'replay', 'wide', 'lineup'] as const;

const buildCamera = (c: ShowConfig, ch: Choreo) => {
  const rig: Record<string, number> = Object.fromEntries(KINDS.map((k) => [k, 0]));
  rig.dolly = 0;
  const tl = gsap.timeline({paused: true});
  const shots = [...c.shots].sort((a, b) => a.from - b.from);
  shots.forEach((s, i) => {
    const to: Record<string, number> = {};
    for (const k of KINDS) to[k] = k === s.kind ? 1 : 0;
    tl.to(rig, {...to, duration: Math.max(0.001, s.blend ?? 0), ease: 'power2.inOut'}, s.from);
    const next = shots[i + 1]?.from ?? c.duration;
    tl.fromTo(rig, {dolly: 0}, {dolly: 1, duration: next - s.from, ease: 'sine.inOut', immediateRender: false}, s.from);
  });
  const byId = Object.fromEntries(c.racers.map((r) => [r.id, r]));
  return (vt: number, st: number): CamState => {
    tl.seek(vt, false);
    const d = rig.dolly;
    const pos = (id: string): V3 => {
      const r = byId[id];
      return [laneX(c, r.lane), 0, ch.zAt(r, st)];
    };
    const lead = ch.leaders(st);
    const packZ = (lead[0].z + lead[Math.min(3, lead.length - 1)].z) / 2;
    const W = c.track.lanes * c.track.laneWidth;
    const shotFocus = (kind: string) => shots.filter((s) => s.kind === kind && s.from <= vt + 0.001).pop()?.focus ?? [];
    const cands: Record<string, [V3, V3, number]> = {};
    {
      const f = shotFocus('hook').map(pos);
      const m: V3 = f.length ? [(f[0][0] + f[f.length - 1][0]) / 2, 0, f[0][2]] : [0, 0, 0];
      cands.hook = [[m[0] - 0.2, 1.05, m[2] + 5.4 - 1.0 * d], [m[0], 0.95, m[2]], 36];
    }
    cands.crane = [[W * 0.9 - 6 * d, 13 - 5 * d, -16 + 6 * d], [0, 1.0, 8], 46];
    cands.lineup = [[W / 2 + 3 - 8 * d, 1.4, 3.5], [W / 2 - 6 - 8 * d, 1.1, 0], 38];
    cands.front = [[0.4, 1.45, Math.max(packZ, 0) + 7.5 - 1.2 * d], [0, 1.0, Math.max(packZ, 0) - 3], 42];
    {
      const f = shotFocus('side').map(pos);
      const fz = f.length ? f[0][2] : packZ;
      const fx = f.length ? f[0][0] : 0;
      cands.side = [[W / 2 + 2.2, 3.0, fz + 8.5 - 1.2 * d], [fx - 2.2, 1.7, fz - 0.5], 50];
    }
    {
      const f = shotFocus('replay').map(pos);
      const p = f.length ? f[0] : [0, 0, packZ];
      cands.replay = [[p[0] - 3.2, 2.6 - 0.6 * d, p[2] - 4.6 + 1.0 * d], [p[0] + 0.2, 1.2, p[2] + 1.8], 42];
    }
    cands.wide = [[W / 2 + 3.5, 5.5 - 1.5 * d, packZ + 17 - 3 * d], [-0.5, 1.0, packZ - 1], 46];
    let P: V3 = [0, 0, 0];
    let T: V3 = [0, 0, 0];
    let F = 0;
    let ws = 0;
    for (const k of KINDS) {
      const w = rig[k];
      if (w < 1e-4) continue;
      const [p, t, f] = cands[k];
      P = [P[0] + p[0] * w, P[1] + p[1] * w, P[2] + p[2] * w];
      T = [T[0] + t[0] * w, T[1] + t[1] * w, T[2] + t[2] * w];
      F += f * w;
      ws += w;
    }
    if (ws < 1e-4) return {pos: cands.wide[0], target: cands.wide[1], fov: 46};
    return {pos: [P[0] / ws, P[1] / ws, P[2] / ws], target: [T[0] / ws, T[1] / ws, T[2] / ws], fov: F / ws};
  };
};

const CameraRig: React.FC<{cam: CamState}> = ({cam}) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  camera.position.set(...cam.pos);
  camera.fov = cam.fov;
  camera.near = 0.1;
  camera.far = 600;
  camera.updateProjectionMatrix();
  camera.lookAt(...cam.target);
  camera.updateMatrixWorld();
  return null;
};

// Hold the first frame of each render tab until the postprocessing composer exists.
export const Fx: React.FC<{replay: boolean; bloom?: number; threshold?: number; vignette?: number; replayVignette?: number; hdr?: boolean}> = ({replay, bloom = 0.35, threshold = 0.9, vignette = 0.32, replayVignette = 0.65, hdr = false}) => {
  const ref = useRef<{passes: unknown[]} | null>(null);
  const advance = useThree((s) => s.advance);
  const [h] = useState(() => delayRender('postprocessing ready', {timeoutInMilliseconds: 30000}));
  useEffect(() => {
    let n = 0;
    let raf = 0;
    const tick = () => {
      if (ref.current && ref.current.passes.length > 1) {
        advance(performance.now());
        continueRender(h);
      } else if (n++ < 600) raf = requestAnimationFrame(tick);
      else continueRender(h);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [advance, h]);
  return (
    <EffectComposer ref={ref as never} multisampling={0} frameBufferType={hdr ? THREE.HalfFloatType : THREE.UnsignedByteType} enableNormalPass={false}>
      <Bloom intensity={bloom} luminanceThreshold={threshold} luminanceSmoothing={0.1} mipmapBlur {...(hdr ? {radius: 0.75, levels: 8} : {})} />
      <Vignette offset={0.3} darkness={replay ? replayVignette : vignette} />
    </EffectComposer>
  );
};

const Sky: React.FC = () => {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {top: {value: new THREE.Color('#3f8fe0')}, bottom: {value: new THREE.Color('#d8ecff')}},
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.1,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, h),1.0); }',
      }),
    [],
  );
  return (
    <mesh material={mat}>
      <sphereGeometry args={[400, 32, 16]} />
    </mesh>
  );
};

export const Show: React.FC<ShowProps> = ({data, fx = true}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const c = useConfig(data);
  const lib = useLibrary();
  const ch = useMemo(() => (c ? buildChoreo(c) : null), [c]);
  const cam = useMemo(() => (c && ch ? buildCamera(c, ch) : null), [c, ch]);
  const athletes = useMemo<Athlete[]>(() => (c && lib ? c.racers.map((r) => makeAthlete(lib, r)) : []), [c, lib]);
  if (!c || !lib || !ch || !cam) return <AbsoluteFill style={{background: '#9cc8ee'}} />;

  const vt = frame / fps;
  const {st, replay} = simTime(c, vt);
  const states = athletes.map((a) => ch.state(a.racer, st));
  athletes.forEach((a, i) => {
    const s = states[i];
    poseAthlete(a, new THREE.Vector3(s.x, s.y, s.z), s.yaw, s.layers);
  });
  const cs = cam(vt, st);
  const hammerAngles = c.track.hammers.map((h) => ch.hammerAngle(h, st));
  const hype = Math.min(1, Math.max(0, st > c.gun ? 0.6 : 0.25) + c.events.reduce((m, e) => Math.max(m, st >= e.t && st < e.t + 2.5 ? 1 : 0), 0));
  const sunTarget = ch.leaders(st)[0].z;

  return (
    <AbsoluteFill style={{background: '#9cc8ee'}}>
      <ThreeCanvas
        width={width}
        height={height}
        camera={{fov: 45, position: [10, 8, -10]}}
        shadows={{type: THREE.PCFSoftShadowMap}}
        gl={{antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05}}
      >
        <CameraRig cam={cs} />
        <Sky />
        <fog attach="fog" args={['#d8ecff', 120, 380]} />
        <hemisphereLight args={['#eaf4ff', '#7a8c5a', 1.25]} />
        <directionalLight
          position={[18, 30, sunTarget - 12]}
          intensity={2.6}
          castShadow
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-left={-22}
          shadow-camera-right={22}
          shadow-camera-top={22}
          shadow-camera-bottom={-22}
          shadow-camera-near={1}
          shadow-camera-far={90}
          shadow-bias={-0.0004}
        >
          <object3D attach="target" position={[0, 0, sunTarget + 4]} />
        </directionalLight>
        <Stadium c={c} st={st} crowdHype={hype} hammerAngles={hammerAngles} />
        {athletes.map((a) => (
          <group key={a.racer.id}>
            <primitive object={a.rig.root} />
            <primitive object={a.bib} />
            {a.glasses && <primitive object={a.glasses} />}
          </group>
        ))}
        {fx && <Fx replay={replay} />}
      </ThreeCanvas>
      <Broadcast c={c} ch={ch} vt={vt} st={st} replay={replay} cam={cs} athletes={athletes} />
    </AbsoluteFill>
  );
};
