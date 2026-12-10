import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {ThreeCanvas} from '@remotion/three';
import {Lottie, type LottieAnimationData} from '@remotion/lottie';
import gsap from 'gsap';
import pulse from '../public/pulse.json';

// GSAP easings are applied per frame, so every render is identical.
const backOut = gsap.parseEase('back.out(1.7)') as (t: number) => number;

const Cube: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <mesh rotation={[frame * 0.02, frame * 0.03, 0]}>
      <boxGeometry args={[2, 2, 2]} />
      <meshStandardMaterial color="#ffb703" />
    </mesh>
  );
};

export const ToolkitCheck: React.FC = () => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const t = backOut(interpolate(frame, [0, 25], [0, 1], {extrapolateRight: 'clamp'}));
  return (
    <AbsoluteFill style={{background: '#0d1b2a'}}>
      <ThreeCanvas width={width} height={height}>
        <ambientLight intensity={0.6} />
        <directionalLight position={[4, 6, 5]} intensity={3} />
        <Cube />
      </ThreeCanvas>
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 120}}>
        <div
          style={{
            fontFamily: 'Inter, system-ui, sans-serif',
            fontWeight: 800,
            fontSize: 72,
            color: '#fdfaf3',
            transform: `scale(${t})`,
            opacity: t,
          }}
        >
          Toolkit check: Remotion + Three.js + GSAP + Lottie
        </div>
      </AbsoluteFill>
      <div style={{position: 'absolute', top: 60, right: 80, width: 220, height: 220}}>
        <Lottie animationData={pulse as LottieAnimationData} loop />
      </div>
    </AbsoluteFill>
  );
};
