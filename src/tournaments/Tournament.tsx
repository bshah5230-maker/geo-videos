// Tournament playback composition. Plays back pre-simulated data only: no physics runs here.
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {ThreeCanvas} from '@remotion/three';
import {UnsignedByteType} from 'three';
import {useThree} from '@react-three/fiber';
import {Bloom, EffectComposer, Vignette} from '@react-three/postprocessing';
import {AbsoluteFill, CalculateMetadataFunction, continueRender, delayRender, useCurrentFrame, useVideoConfig} from 'remotion';
import {actAtVideo, isSlow, leaderAt, sampleAt, simTimeAt, useTournamentData} from './data';
import {buildCamera, CamState} from './camera';
import {Arena, Obstacle, themeOf} from './Arena';
import {Racer} from './Racers';
import {Particles} from './Particles';
import {Hud} from './Hud';
import type {TournamentProps, V3} from './types';

export const calculateTournamentMetadata: CalculateMetadataFunction<TournamentProps> = ({props}) => ({
  fps: props.fps,
  durationInFrames: Math.round(props.durationSec * props.fps),
  width: props.width ?? 1920,
  height: props.height ?? 1080,
});

// react-postprocessing builds its composer asynchronously. In a Remotion render the first frame
// of each render tab is requested before it exists, and nothing is drawn. Hold that frame until
// the composer has its passes, then draw once more.
const Fx: React.FC<{slow: boolean}> = ({slow}) => {
  const ref = useRef<{passes: unknown[]} | null>(null);
  const advance = useThree((s) => s.advance);
  const [handle] = useState(() => delayRender('postprocessing composer ready', {timeoutInMilliseconds: 30000}));
  useEffect(() => {
    let tries = 0;
    let raf = 0;
    const tick = () => {
      const c = ref.current;
      if (c && c.passes.length > 1) {
        advance(performance.now());
        continueRender(handle);
      } else if (tries++ < 600) raf = requestAnimationFrame(tick);
      else continueRender(handle);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [advance, handle]);
  return (
    // 8-bit buffers: the software WebGL used on GitHub runners has no half-float render targets.
    <EffectComposer ref={ref as never} multisampling={0} frameBufferType={UnsignedByteType} enableNormalPass={false}>
      <Bloom intensity={slow ? 1.5 : 0.9} luminanceThreshold={0.55} luminanceSmoothing={0.25} mipmapBlur />
      <Vignette offset={0.28} darkness={slow ? 0.8 : 0.45} />
    </EffectComposer>
  );
};

const CameraRig: React.FC<{c: CamState}> = ({c}) => {
  const camera = useThree((s) => s.camera) as import('three').PerspectiveCamera;
  camera.position.set(...c.pos);
  camera.fov = c.fov;
  camera.near = 0.1;
  camera.far = 700;
  camera.updateProjectionMatrix();
  camera.lookAt(...c.target);
  camera.updateMatrixWorld();
  return null;
};

export const Tournament: React.FC<TournamentProps> = ({data, fx = true}) => {
  const frame = useCurrentFrame();
  const {fps, width, height} = useVideoConfig();
  const L = useTournamentData(data);
  const cam = useMemo(() => (L ? buildCamera(L) : null), [L]);
  if (!L || !cam) return <AbsoluteFill style={{background: '#05070c'}} />;

  const vt = frame / fps;
  const st = simTimeAt(L.sim, vt);
  const act = actAtVideo(L.sim, vt);
  const th = themeOf(act);
  const smp = sampleAt(L, st);
  const c = cam(vt);
  const slow = isSlow(L.sim, vt);
  const lead = leaderAt(L, st);
  const leaderPos: V3 | null = lead !== null ? smp.racers[lead].pos : null;
  const o = act.arena.origin;
  const actEvents = L.events.events;

  return (
    <AbsoluteFill style={{background: th.bg}}>
      <ThreeCanvas width={width} height={height} camera={{fov: 50, near: 0.1, far: 700, position: [0, 5, -10]}} gl={{antialias: true}}>
        <color attach="background" args={[th.bg]} />
        <fog attach="fog" args={[th.bg, th.fog[0], th.fog[1]]} />
        <CameraRig c={c} />
        <ambientLight intensity={0.55} />
        <hemisphereLight args={['#d6e2ff', '#2a2030', 1.0]} />
        <directionalLight position={[o[0] + 30, o[1] + 60, o[2] - 20]} intensity={1.6} />
        {/* key light from the camera side so racers never read as silhouettes */}
        <directionalLight position={[c.pos[0] + 4, c.pos[1] + 8, c.pos[2]]} intensity={1.4} />
        <Arena act={act} />
        {L.sim.objects.map((info, k) =>
          info.act === act.i ? <Obstacle key={info.id} info={info} pos={smp.objects[k].pos} quat={smp.objects[k].quat} t={st} theme={act.theme} /> : null,
        )}
        {L.sim.racers.map((r) => (
          <Racer key={r.id} info={r} pose={smp.racers[r.idx]} t={st} />
        ))}
        <Particles events={actEvents} st={st} gravity={act.gravity} racerPos={(i) => smp.racers[i].pos} />
        {fx && <Fx slow={!!slow} />}
      </ThreeCanvas>
      <Hud L={L} vt={vt} cam={c} leaderPos={leaderPos} />
    </AbsoluteFill>
  );
};
