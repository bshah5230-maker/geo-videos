import {Config} from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
Config.setConcurrency(null);
// Three.js needs WebGL. "angle" works on GitHub's Linux machines without a GPU.
Config.setChromiumOpenGlRenderer('angle');
