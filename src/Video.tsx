import React from 'react';
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import videoData from '../video-data.json';

const THEMES = [
  { bg: 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)', accent: '#38bdf8' },
  { bg: 'linear-gradient(135deg, #064e3b 0%, #0f172a 100%)', accent: '#34d399' },
  { bg: 'linear-gradient(135deg, #311042 0%, #1e1b4b 100%)', accent: '#c084fc' },
  { bg: 'linear-gradient(135deg, #451a03 0%, #1c1917 100%)', accent: '#fbbf24' },
];

const SceneView: React.FC<{ scene: any; index: number; total: number }> = ({
  scene,
  index,
  total,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const theme = THEMES[index % THEMES.length];

  const fade = interpolate(frame, [0, 15], [0, 1], { extrapolateRight: 'clamp' });
  const pop = spring({ frame, fps, config: { damping: 14 } });

  return (
    <AbsoluteFill
      style={{
        background: theme.bg,
        color: '#ffffff',
        fontFamily: 'sans-serif',
        padding: 80,
        justifyContent: 'center',
        opacity: fade,
      }}
    >
      <Audio src={staticFile('chime.wav')} volume={0.25} />

      {/* Top Chapter & Progress Header */}
      <div
        style={{
          position: 'absolute',
          top: 45,
          left: 80,
          right: 80,
          display: 'flex',
          justifyContent: 'space-between',
          fontSize: 26,
          color: '#cbd5e1',
        }}
      >
        <span>{videoData.seriesTitle}</span>
        <span>
          Chapter {index + 1} / {total}
        </span>
      </div>

      {/* Layout 1: Intro */}
      {scene.layout === 'intro' && (
        <div style={{ textAlign: 'center', transform: `scale(${pop})` }}>
          <div style={{ fontSize: 34, color: theme.accent, fontWeight: 700, marginBottom: 20 }}>
            GEOGRAPHY & GLOBAL DATA
          </div>
          <div style={{ fontSize: 82, fontWeight: 800, lineHeight: 1.15 }}>{scene.title}</div>
          <div style={{ fontSize: 38, color: '#e2e8f0', marginTop: 30 }}>{scene.subtitle}</div>
        </div>
      )}

      {/* Layout 2: Split-Screen Country Comparison */}
      {scene.layout === 'compare' && (
        <div>
          <div style={{ fontSize: 52, fontWeight: 800, marginBottom: 50, textAlign: 'center' }}>
            {scene.title}
          </div>
          <div style={{ display: 'flex', gap: 50, justifyContent: 'center' }}>
            {[scene.left, scene.right].map((item: any, idx: number) => (
              <div
                key={idx}
                style={{
                  flex: 1,
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  borderRadius: 28,
                  padding: 50,
                  border: `3px solid ${idx === 0 ? theme.accent : '#94a3b8'}`,
                  transform: `translateY(${(1 - pop) * 40}px)`,
                }}
              >
                <div style={{ fontSize: 46, fontWeight: 800, color: theme.accent }}>
                  {item?.name}
                </div>
                <div style={{ fontSize: 64, fontWeight: 900, margin: '25px 0' }}>
                  {item?.value}
                </div>
                <div style={{ fontSize: 30, color: '#e2e8f0', lineHeight: 1.4 }}>{item?.note}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Layout 3: Animated Bar Chart */}
      {scene.layout === 'chart' && (
        <div>
          <div style={{ fontSize: 52, fontWeight: 800, marginBottom: 45 }}>{scene.title}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            {(scene.bars || []).map((bar: any, idx: number) => {
              const widthPct = interpolate(frame, [10, 55], [0, bar.percent || 50], {
                extrapolateRight: 'clamp',
              });
              return (
                <div key={idx}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 32,
                      fontWeight: 700,
                      marginBottom: 10,
                    }}
                  >
                    <span>{bar.label}</span>
                    <span style={{ color: theme.accent }}>{bar.displayValue}</span>
                  </div>
                  <div
                    style={{
                      height: 36,
                      backgroundColor: 'rgba(255,255,255,0.12)',
                      borderRadius: 18,
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${widthPct}%`,
                        height: '100%',
                        backgroundColor: theme.accent,
                        borderRadius: 18,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Layout 4: Deep-Dive Fact Card */}
      {scene.layout === 'fact' && (
        <div
          style={{
            backgroundColor: 'rgba(255,255,255,0.08)',
            borderLeft: `12px solid ${theme.accent}`,
            borderRadius: 24,
            padding: 65,
            transform: `scale(${pop})`,
          }}
        >
          <div style={{ fontSize: 30, fontWeight: 700, color: theme.accent, marginBottom: 18 }}>
            KEY INSIGHT
          </div>
          <div style={{ fontSize: 58, fontWeight: 800, marginBottom: 30 }}>{scene.title}</div>
          <div style={{ fontSize: 38, lineHeight: 1.5, color: '#f1f5f9' }}>{scene.body}</div>
        </div>
      )}

      {/* Bottom Progress Bar */}
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          height: 12,
          width: `${((index + 1) / total) * 100}%`,
          backgroundColor: theme.accent,
        }}
      />
    </AbsoluteFill>
  );
};

export const GeoVideo: React.FC = () => {
  const { fps } = useVideoConfig();
  let currentFrame = 0;

  return (
    <AbsoluteFill style={{ backgroundColor: '#0f172a' }}>
      <Audio src={staticFile('ambient.wav')} loop volume={0.18} />
      {videoData.scenes.map((scene, index) => {
        const durationInFrames = scene.durationSec * fps;
        const from = currentFrame;
        currentFrame += durationInFrames;
        return (
          <Sequence key={index} from={from} durationInFrames={durationInFrames}>
            <SceneView scene={scene} index={index} total={videoData.scenes.length} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

