import React from 'react';
import {Composition} from 'remotion';
import {ToolkitCheck} from './ToolkitCheck';
import {calculateMapMetadata, MapStory} from './map/MapStory';
import type {MapStoryProps} from './map/types';
import mapDemo from '../examples/map-demo.json';

const EMPTY_STORY: MapStoryProps = {
  data: 'map-demo',
  bbox: [26, 43.4, 31.2, 46.6],
  durationInFrames: 30,
  camera: [{frame: 0, center: [28.6, 45], zoom: 1}],
  paths: [],
  areas: [],
  markers: [],
  movers: [],
  counters: [],
  captions: [],
  sources: [],
};

// ToolkitCheck: short test video proving Remotion + Three.js + GSAP + Lottie render on GitHub Actions.
// MapStory: reusable "maps that move" renderer. Pass a story JSON with --props=path/to/story.json.
export const Root: React.FC = () => (
  <>
    <Composition id="ToolkitCheck" component={ToolkitCheck} durationInFrames={150} fps={30} width={1920} height={1080} />
    {/* MapStory starts EMPTY on purpose: Remotion merges a story's props over the defaults,
        so demo defaults would leak into any scene that leaves a key out. */}
    <Composition
      id="MapStory"
      component={MapStory}
      defaultProps={EMPTY_STORY}
      calculateMetadata={calculateMapMetadata}
      durationInFrames={300}
      fps={30}
      width={1920}
      height={1080}
    />
    {/* MapDemo: the demo story, for previewing the tool in Remotion Studio. */}
    <Composition
      id="MapDemo"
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
