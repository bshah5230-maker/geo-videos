import React from 'react';
import {Composition} from 'remotion';
import {ToolkitCheck} from './ToolkitCheck';
import {calculateMapMetadata, MapStory} from './map/MapStory';
import type {MapStoryProps} from './map/types';
import mapDemo from '../examples/map-demo.json';
import {calculateTournamentMetadata, Tournament} from './tournaments/Tournament';
import {TournamentLivePreview} from './tournaments/LivePreview';
import type {TournamentProps} from './tournaments/types';
import {ShowLab} from './show/Lab';
import {Show, calculateShowMetadata} from './show/Show';
import {PredictPhysics, calculatePredictMetadata} from './puzzles/PredictPhysics';
import {PilotStill, calculatePilotMetadata, type PilotStillProps} from './mascot/PilotStill';
import {HostClip, calculateHostClipMetadata, type HostClipProps} from './mascot/HostClip';
import {RaceShow, calculateRaceMetadata, type RaceProps} from './race/RaceShow';
import {InkScene, calculateInkMetadata, type InkProps} from './ink/InkScene';
import {SoftScene, calculateSoftMetadata, type SoftProps} from './soft/SoftScene';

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
    {/* Tournament: plays back public/tournament/<data>/ (built by npm run tournament). */}
    <Composition
      id="Tournament"
      component={Tournament}
      defaultProps={{data: 'current', fps: 30, durationSec: 80} as TournamentProps}
      calculateMetadata={calculateTournamentMetadata}
      durationInFrames={2400}
      fps={30}
      width={1920}
      height={1080}
    />
    {/* Studio-only live physics preview (@react-three/rapier); never rendered. */}
    <Composition id="TournamentLivePreview" component={TournamentLivePreview} durationInFrames={600} fps={30} width={1920} height={1080} />
    {/* Dev: every CC0 body with a retargeted clip */}
    <Composition
      id="PredictPhysics"
      component={PredictPhysics}
      calculateMetadata={calculatePredictMetadata}
      durationInFrames={3900}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{data: 'ptp01', fps: 30, durationSec: 130, fx: true}}
    />
    <Composition
      id="Show"
      component={Show}
      calculateMetadata={calculateShowMetadata}
      durationInFrames={600}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{data: 'ep01-sample', fps: 30, durationSec: 20, fx: true}}
    />
    {/* RaceShow: ramp races between real-shaped racers (racers, words and cameras passed in as props) */}
    <Composition
      id="RaceShow"
      component={RaceShow}
      calculateMetadata={calculateRaceMetadata}
      durationInFrames={30}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{w: 1920, h: 1080, seconds: 1, look: {concrete: '#123c40', groove: '#041416', steel: '#1d3436', floor: '#0a2326', strip: '#ffb02e', beam: '#ffd08a', key: '#fff0dc', rim: '#ffb35c', haze: '#06191c'}, ramp: {len: 4, angle: 20, laneW: 0.6, runout: 1.2, lanes: [{z: -0.45}, {z: 0.45}], gateX: 0.32}, release: 0.2, racers: [], shots: [{t: 0, pos: [3, 1.5, 4], target: [2, 0.6, 0], fov: 40}], cards: []} as RaceProps}
    />
    {/* InkScene: hand-drawn ink look (cel shading, wobbly ink outlines, painted surfaces) for any props-built scene */}
    <Composition
      id="InkScene"
      component={InkScene}
      calculateMetadata={calculateInkMetadata}
      durationInFrames={30}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{w: 1920, h: 1080, cam: {pos: [0, 1.5, 5], target: [0, 1, 0], fov: 40}, sky: {top: '#9fd0ff', bottom: '#fff4dd', strokes: ['#ffffff']}, ambient: {sky: '#ffffff', ground: '#888888', i: 1}, lights: [{kind: 'dir', pos: [3, 6, 4], color: '#ffffff', i: 2}], objects: []} as InkProps}
    />
    {/* SoftScene: 3D animated-film look (physical materials, soft shadows, sky reflections, AO, depth of field) */}
    <Composition id="SoftScene" component={SoftScene} calculateMetadata={calculateSoftMetadata} durationInFrames={1} fps={24} width={1920} height={1080}
      defaultProps={{w: 1920, h: 1080, cam: {pos: [0, 1.5, 6], target: [0, 1, 0], fov: 40}, sky: {top: '#3a6fd8', mid: '#9cc4f0', bottom: '#d8c8a8'}, sun: {dir: [0.5, -0.4, 0.6], color: '#ffd9a0', i: 3}, objects: []} as SoftProps} />
    {/* HostClip: short motion tests of the host rig (design + keys passed in as props) */}
    <Composition
      id="HostClip"
      component={HostClip}
      calculateMetadata={calculateHostClipMetadata}
      durationInFrames={150}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{cfg: {design: {limb: '#cccccc', accent: '#888888', accentDark: '#555555', helmet: '#dddddd', strap: '#999999', visor: '#222222', eyes: '#ffffff', badge: '00'}, poses: {}, at: [0, 0, 0], keys: [{t: 0, pose: 'x'}]}, cam: {pos: [0, 1.5, 4], target: [0, 1, 0], fov: 40}, seconds: 5, w: 1080, h: 1920} as HostClipProps}
    />
    {/* PilotStill: stills of the stick-pilot rig (design + pose passed in as props from the stories repo) */}
    <Composition
      id="PilotStill"
      component={PilotStill}
      calculateMetadata={calculatePilotMetadata}
      durationInFrames={1}
      fps={30}
      width={900}
      height={1200}
      defaultProps={{design: {limb: '#cccccc', accent: '#888888', accentDark: '#555555', helmet: '#dddddd', strap: '#999999', visor: '#222222', eyes: '#ffffff', badge: '00'}, w: 900, h: 1200} as PilotStillProps}
    />
    <Composition id="ShowLab" component={ShowLab} durationInFrames={90} fps={30} width={1920} height={1080} defaultProps={{clip: 'Sprint_Loop' as const}} />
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
