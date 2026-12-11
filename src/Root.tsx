import React from 'react';
import {Composition} from 'remotion';
import {ToolkitCheck} from './ToolkitCheck';
import {calculateMapMetadata, MapStory} from './map/MapStory';
import type {MapStoryProps} from './map/types';
import mapDemo from '../examples/map-demo.json';

// ToolkitCheck: short test video proving Remotion + Three.js + GSAP + Lottie render on GitHub Actions.
// MapStory: reusable "maps that move" renderer. Pass a story JSON with --props=path/to/story.json.
export const Root: React.FC = () => (
  <>
    <Composition id="ToolkitCheck" component={ToolkitCheck} durationInFrames={150} fps={30} width={1920} height={1080} />
    <Composition
      id="MapStory"
      component={MapStory}
      defaultProps={mapDemo as unknown as MapStoryProps}
      calculateMetadata={calculateMapMetadata}
      durationInFrames={300}
      fps={30}
      width={1920}
      height={1080}
    />
  </>
);
