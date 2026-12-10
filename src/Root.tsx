import React from 'react';
import { Composition } from 'remotion';
import { GeoVideo } from './Video';
import videoData from '../video-data.json';

export const RemotionRoot: React.FC = () => {
  const fps = 30;
  const totalSeconds = videoData.scenes.reduce((acc, s) => acc + s.durationSec, 0);

  return (
    <Composition
      id="GeoVideo"
      component={GeoVideo}
      durationInFrames={Math.max(30, totalSeconds * fps)}
      fps={fps}
      width={1920}
      height={1080}
    />
  );
};

