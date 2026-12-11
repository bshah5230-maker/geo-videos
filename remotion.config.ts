import {Config} from '@remotion/cli/config';

Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(92);
Config.setConcurrency(null);
// Three.js needs WebGL. GitHub's free Linux runners have no GPU, so use
// "swangle" (software WebGL). Plain "angle" fails there with "Error creating WebGL context".
Config.setChromiumOpenGlRenderer('swangle');
