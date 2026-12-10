import React from 'react';
import {Composition} from 'remotion';
import {ToolkitCheck} from './ToolkitCheck';

// Add your own video templates here later. ToolkitCheck is a short test video
// that proves Remotion + Three.js + GSAP + Lottie all render on GitHub Actions.
export const Root: React.FC = () => (
  <>
    <Composition
      id="ToolkitCheck"
      component={ToolkitCheck}
      durationInFrames={150}
      fps={30}
      width={1920}
      height={1080}
    />
  </>
);
