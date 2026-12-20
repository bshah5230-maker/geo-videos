// "Predict the Physics" puzzle episode: bright science-studio playback of pre-simulated puzzles
// (Rapier) with GSAP camera, three.quarks particles, postprocessing and a text/diagram overlay.
import React, {useMemo} from 'react';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {AbsoluteFill, CalculateMetadataFunction, useCurrentFrame, useVideoConfig} from 'remotion';
import '@fontsource/anton/400.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/900.css';
import {Fx} from '../show/Show';
import {Chamber, type ChamberLook} from './Chamber';
import {CinematicChamber, CineEnv, CineLights, DomeMarks, type CineLook} from './CinematicChamber';
import {Trails} from './Trails';
import {cameraAt, Cam, shotAt, type Shots} from './camera';
import {segmentAt, simAt, useEpisode, poseAt} from './data';
import {Dominoes, RollRace, TrackRace} from './Scenes';
import {GenericScene} from './GenericScene';
import {LoopTrack, type LoopTrackData} from './LoopTrack';
import {PilotCart, type PilotConfig} from './PilotCart';
import {HostPilot, type HostConfig} from './HostPilot';
import {Overlay} from './Overlay';
import {FxEvent, Particles} from './Particles';

// thumb: a still of one puzzle at sim time st from a chosen camera, scene only (text is added later)
export type Thumb = {puzzle: string; st: number; cam: {pos: [number, number, number]; target: [number, number, number]; fov: number}; gridAlpha?: number; trails?: boolean; top?: string; horizon?: string; floor?: string; exposure?: number; hideShapes?: string[]};
export type PredictProps = {data: string; fps: number; durationSec: number; fx?: boolean; portrait?: boolean; thumb?: Thumb; width?: number; height?: number};
export const calculatePredictMetadata: CalculateMetadataFunction<PredictProps> = ({props}) => ({
  fps: props.fps,
  durationInFrames: Math.round(props.durationSec * props.fps),
  width: props.width ?? (props.portrait ? 1080 : 1920),
  height: props.height ?? (props.portrait ? 1920 : 1080),
});

const CameraRig: React.FC<{cam: Cam}> = ({cam}) => {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  camera.position.set(...cam.pos);
  camera.fov = cam.fov;
  camera.near = 0.01;
  camera.far = 400;
  camera.updateProjectionMatrix();
  camera.up.set(...(cam.up ?? [0, 1, 0]));
  camera.lookAt(...cam.target);
  camera.updateMatrixWorld();
  return null;
};

const Backdrop: React.FC<{top: string; horizon: string}> = ({top, horizon}) => {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {top: {value: new THREE.Color(top)}, mid: {value: new THREE.Color(horizon)}},
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top; uniform vec3 mid; varying vec3 vP; void main(){ float h = clamp(vP.y*1.4,0.0,1.0); gl_FragColor = vec4(mix(mid, top, h),1.0); }',
      }),
    [top, horizon],
  );
  return (
    <mesh material={mat}>
      <sphereGeometry args={[150, 32, 16]} />
    </mesh>
  );
};

// Shadow-casting key light that covers the area around `c` (size s metres).
const Lights: React.FC<{c: [number, number, number]; s: number; keyC?: string; rimC?: string}> = ({c, s, keyC = '#ffffff', rimC = '#ffffff'}) => (
  <>
    <hemisphereLight args={[keyC, '#d9dee6', 1.35]} />
    <directionalLight
      color={keyC}
      position={[c[0] + s * 0.5, c[1] + s * 1.4, c[2] + s * 0.7]}
      intensity={2.1}
      castShadow
      shadow-mapSize-width={2048}
      shadow-mapSize-height={2048}
      shadow-camera-left={-s}
      shadow-camera-right={s}
      shadow-camera-top={s}
      shadow-camera-bottom={-s}
      shadow-camera-near={0.05}
      shadow-camera-far={s * 5}
      shadow-bias={-0.0003}
      shadow-normalBias={0.01}
      shadow-radius={6}
    >
      <object3D attach="target" position={c} />
    </directionalLight>
    <directionalLight position={[c[0] - s, c[1] + s * 0.6, c[2] - s * 0.4]} intensity={rimC === '#ffffff' ? 0.55 : 1.6} color={rimC} />
  </>
);

export const PredictPhysics: React.FC<PredictProps> = ({data, fx = true, thumb}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const ep = useEpisode(data);
  // particle events: impacts (sim clock) per puzzle + confetti at the right answer (video clock)
  const fxEvents = useMemo(() => {
    if (!ep) return {sim: {} as Record<string, FxEvent[]>, video: [] as FxEvent[]};
    const sim: Record<string, FxEvent[]> = {};
    for (const [id, s] of Object.entries(ep.sims)) {
      sim[id] = s.events
        .filter((e) => e.type === 'impact' && e.pos)
        .map((e, i) => ({t: e.t, kind: 'dust' as const, pos: e.pos!, scale: s.sim === 'domino-grow' ? Math.max(0.25, (e.size ?? 1) * 1.2) : 0.6, seed: 1000 + i * 7919}));
    }
    const video: FxEvent[] = [];
    ep.tl.checks.forEach((c, i) => {
      const s = ep.sims[c.puzzle];
      const pz = ep.tl.puzzles.find((p) => p.id === c.puzzle)!;
      let pos: [number, number, number] = [0, 0.2, 0];
      const gs = s as unknown as {generic?: boolean; grid?: {pos: number[]; h: number}};
      if (gs.generic) {
        pos = [gs.grid?.pos[0] ?? 0, Math.min(1.2, (gs.grid?.h ?? 1) * 0.35), 0.3];
      } else if (s.sim === 'domino-grow') {
        const d = (s.geometry as {dims: {x: number; h: number}[]}).dims;
        pos = [d[d.length - 1].x + 1.5, 0.3, 0];
      } else {
        const idx = (s.objects as {key: string}[]).findIndex((o) => o.key === pz.answer);
        const P = new THREE.Vector3();
        poseAt(s, idx, (s.frames - 1) / s.hz, P, new THREE.Quaternion());
        pos = [P.x, P.y + 0.1, P.z];
      }
      video.push({t: c.t, kind: 'confetti', pos, scale: s.sim === 'domino-grow' ? 3 : 1, seed: 77 + i * 131});
    });
    return {sim, video};
  }, [ep]);
  if (!ep) return <AbsoluteFill style={{background: '#f4f6f9'}} />;

  const vt = frame / fps;
  const seg = segmentAt(ep.tl, vt);
  const at0 = simAt(ep.tl, vt);
  const puzzle = thumb?.puzzle ?? at0.puzzle;
  const st = thumb?.st ?? at0.st;
  const sim = ep.sims[puzzle];
  const pz = ep.tl.puzzles.find((p) => p.id === puzzle)!;
  const portrait = height > width;
  const cam = thumb ? thumb.cam : cameraAt(ep.tl, ep.sims, vt, puzzle, st, portrait);
  // Shorts: letters on the objects while choosing only (the reveal stays clean, chips stay at the bottom)
  const badges: boolean | 'tags' = ['question', 'choices', 'pause', ...(height > width ? [] : ['reveal'])].includes(seg.kind) ? true : height > width && seg.kind === 'replay' ? 'tags' : false; // Shorts replay: name tags (e.g. ALONE) stay
  const gsim = sim as unknown as {generic?: boolean; grid?: {pos: number[]; w: number; h: number}};
  // blueprint draw-on during the promise intro: lines first, then the set fills in
  const bp = seg.kind === 'promise' ? 1 - Math.min(1, Math.max(0, (vt - seg.from) / (seg.to - seg.from) - 0.35) / 0.45) : 0;
  // look: 'chamber' = architectural test chamber + glowing path trails (drawn only from the reveal on)
  const look = (ep.tl as unknown as {look?: {kind: string; palette: ChamberLook & CineLook; trailFrom: number; trailRadius: number; trailFade?: number; bloomThreshold: number; exposure?: number; fog?: [number, number]; domeMarks?: {label: string; y: number}[]; hall?: {W: number; H: number; D: number; back: number}}}).look;
  const cine = look?.kind === 'cinematic' && !thumb; // dark cinematic hall + neon trails
  const chamber = (look?.kind === 'chamber' || cine) && !thumb;
  const pathTrails = chamber && ((look as {trailKinds?: string[]}).trailKinds ?? ['reveal', 'face', 'replay', 'winner', 'endcard']).includes(seg.kind); // a Short can keep trails off shots where they would cross the host
  const trails = chamber ? false : thumb ? !!thumb.trails : ['reveal', 'replay', 'hook'].includes(seg.kind);
  const light: [[number, number, number], number] = gsim.generic && gsim.grid
    ? [[gsim.grid.pos[0], gsim.grid.h * 0.3, 0], Math.max(gsim.grid.w, gsim.grid.h) * 0.75]
    : sim.sim === 'roll-race' ? [[0, 0.3, 3.3], 5] : sim.sim === 'track-race' ? [[0, 0.8, 2.2], 4] : [[5.5, 0.5, 0], 8];

  // per-act lighting: same indigo lab, different key/rim light and backdrop tint per act
  const acts = ep.tl.acts ?? [];
  const pIdx = ep.tl.puzzles.findIndex((p) => p.id === puzzle);
  const act = [...acts].reverse().find((a) => ep.tl.puzzles.findIndex((p) => p.id === a.from) <= pIdx);
  const mix = (a: string, b: string | undefined, k: number) => (b ? '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString() : a);
  const bTop = cine ? look!.palette.haze : chamber ? look!.palette.wall : thumb?.top ?? mix(ep.tl.studio.top, act?.tint, 0.45);
  const bHor = cine ? look!.palette.haze : chamber ? look!.palette.wall : thumb?.horizon ?? mix(ep.tl.studio.horizon, act?.tint, 0.3);
  return (
    <AbsoluteFill style={{background: bHor}}>
      <ThreeCanvas width={width} height={height} camera={{fov: 40, position: [3, 2, -2]}} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: thumb?.exposure ?? (cine ? look!.exposure ?? 0.9 : 1.0)}}>
        <CameraRig cam={cam} />
        <Backdrop top={bTop} horizon={bHor} />
        {!chamber && <fog attach="fog" args={[bHor, 14, 70]} />}
        {cine && <fog attach="fog" args={[look!.palette.haze, ...(look!.fog ?? [10, 45])]} />}
        {cine && <CineEnv />}
        {cine ? <CineLights look={look!.palette} c={light[0]} s={light[1]} /> : <Lights c={light[0]} s={light[1]} keyC={act?.key} rimC={act?.rim} />}
        {chamber && !cine && gsim.grid && <Chamber look={look!.palette} cx={gsim.grid.pos[0]} zBack={Math.min(gsim.grid.pos[2] ?? -1, -1.8)} />}
        {cine && gsim.grid && (look!.hall ? <CinematicChamber look={look!.palette} cx={0} zBack={look!.hall.back} W={look!.hall.W} H={look!.hall.H} D={look!.hall.D} ruler={(look!.hall as {ruler?: {x: number; z: number}}).ruler} /> : <CinematicChamber look={look!.palette} cx={gsim.grid.pos[0]} zBack={Math.min(gsim.grid.pos[2] ?? -1, -2.2)} />)}
        {cine && look!.domeMarks && ((gsim as unknown as {statics?: {shape: string; size: number[]; pos: number[]}[]}).statics ?? []).filter((x: {shape: string}) => x.shape === 'hemisphere').map((x: {size: number[]; pos: number[]}, k: number) => <DomeMarks key={k} R={x.size[0]} pos={x.pos} marks={look!.domeMarks!} overlay={['hook', 'pause', 'question', 'choices', 'loopback'].includes(seg.kind)} />)}
        {pathTrails && <Trails sim={sim} from={look!.trailFrom} st={Math.min(st, (look as {trailUntil?: number}).trailUntil ?? Infinity)} radius={look!.trailRadius} fade={look!.trailFade} style={cine ? 'neon' : 'outlined'} />}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.003, 0]} receiveShadow visible={!chamber}>
          <planeGeometry args={[300, 300]} />
          <meshStandardMaterial color={thumb?.floor ?? ep.tl.studio.floor} roughness={0.9} />
        </mesh>
        {sim.sim === 'roll-race' && <RollRace sim={sim} st={st} colors={pz.colors} badges={badges === true} />}
        {sim.sim === 'track-race' && <TrackRace sim={sim} st={st} colors={pz.colors} badges={badges === true} />}
        {sim.sim === 'domino-grow' && <Dominoes sim={sim} st={st} />}
        {gsim.generic && (sim as unknown as {loopTrack?: LoopTrackData}).loopTrack && <LoopTrack data={(sim as unknown as {loopTrack: LoopTrackData}).loopTrack} towerX={(sim as unknown as {statics: {pos: number[]}[]}).statics[0].pos[0]} premise={seg.kind === 'pause' ? (look as {premise?: string}).premise : undefined} />}
        {gsim.generic &&
          (() => {
            // rider + cart: pose from the sim; expression from the sim's own events (never feeds back)
            const objs = (sim as unknown as {objects: {look?: string; color?: string}[]}).objects ?? [];
            const i = objs.findIndex((o) => o.look === 'pilot-cart');
            const pilot = (ep.tl as unknown as {pilot?: PilotConfig}).pilot;
            if (i < 0 || !pilot) return null;
            const P = new THREE.Vector3();
            const Q = new THREE.Quaternion();
            poseAt(sim, i, Math.max(0, st), P, Q);
            const ev = (sim as unknown as {events?: {t: number; type: string}[]}).events ?? [];
            const tL = ev.find((e) => e.type === 'liftoff')?.t ?? Infinity;
            const tI = ev.find((e) => e.type === 'impact')?.t ?? Infinity;
            const phase = st >= tI ? 'after' : st >= tL ? 'air' : 'ride';
            return <PilotCart pos={P} quat={Q} color={objs[i].color === '#ff6b6b' ? '#d90f1a' : objs[i].color ?? '#d90f1a'} pilot={pilot} phase={phase} t={st} />;
          })()}
        {(ep.tl as unknown as {host?: HostConfig}).host && !thumb && (
          <HostPilot
            cfg={(ep.tl as unknown as {host: HostConfig}).host}
            vt={vt}
            world={{
              camAt: (t: number) => {
                const c = shotAt((ep.tl as unknown as {look?: {shots?: Shots}}).look?.shots, ep.tl.segments, t) ?? cam;
                return {pos: new THREE.Vector3(...c.pos), target: new THREE.Vector3(...c.target), fov: c.fov};
              },
              objAt: (key: string, t: number) => {
                const a = simAt(ep.tl, t);
                const sm = ep.sims[a.puzzle] as unknown as {objects?: {key: string}[]};
                const i = sm?.objects?.findIndex((o) => o.key === key) ?? -1;
                if (i < 0) return null;
                const P = new THREE.Vector3();
                poseAt(ep.sims[a.puzzle], i, a.st, P, new THREE.Quaternion());
                return P;
              },
            }}
          />
        )}
        {gsim.generic && <GenericScene sim={sim} st={st} bp={thumb ? 0 : bp} trails={trails} badges={thumb || cine ? false : badges} portrait={height > width} gridAlpha={chamber ? 0 : thumb?.gridAlpha ?? 1} marks={!thumb && !chamber} hideShapes={thumb?.hideShapes} letters={!(chamber && sim.objects?.length === 1)} cine={cine} />}
        {!thumb && <Particles events={fxEvents.sim[puzzle] ?? []} now={st} />}
        {!thumb && <Particles events={fxEvents.video.filter((e) => ep.tl.checks.find((c) => c.t === e.t)?.puzzle === puzzle)} now={vt} />}
        {fx && <Fx replay={seg.kind === 'replay'} bloom={cine ? 1.1 : chamber ? 0.6 : 0.25} threshold={chamber ? look!.bloomThreshold : 0.985} vignette={cine ? 0.45 : 0.18} replayVignette={0.5} hdr={cine} />}
      </ThreeCanvas>
      {!thumb && <Overlay tl={ep.tl} sims={ep.sims} vt={vt} beats={ep.beats} accent={act?.accent} portrait={portrait} />}
    </AbsoluteFill>
  );
};
