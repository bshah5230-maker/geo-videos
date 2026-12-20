// On-screen text and graphics for puzzle episodes. Big bold type for phones; the timeline
// builder guarantees at most 8 words of overlay text at any moment.
import React from 'react';
import {AbsoluteFill, interpolate, Sequence, spring, useVideoConfig} from 'remotion';
import {Lottie, LottieAnimationData} from '@remotion/lottie';
import ring from '../tournaments/lottie/countdown_ring.json';
import check from './lottie/check.json';
import coin from './lottie/coin.json';
import type {SimData, Timeline} from './types';
import {Diagram} from './Diagrams';
import {DISPLAY, INK, UI} from './data';
import {DOMINO_COLORS} from './Scenes';

const card = '0 10px 40px rgba(20,33,61,.18)';
const YEL = '#ffd23f';
const DIA_SCALE = Math.min(840 / 780, 570 / 430);

const useAnim = () => {
  const {fps} = useVideoConfig();
  return (vt: number, from: number, to: number) => {
    const s = spring({frame: Math.round((vt - from) * fps), fps, config: {damping: 13, stiffness: 170}});
    const out = interpolate(vt, [to - 0.22, to], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    return {s, o: Math.min(1, s * 1.6) * out};
  };
};

const lum = (hex?: string) => {
  const n = parseInt((hex ?? '#ffffff').replace('#', '').slice(0, 6), 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

export const Overlay: React.FC<{tl: Timeline; sims: Record<string, SimData>; vt: number; beats: number[]; accent?: string; portrait?: boolean}> = ({tl, sims, vt, beats, accent, portrait = false}) => {
  // Shorts (9:16): keep clear of YouTube's top bar, right-side buttons and bottom caption area
  const PT = portrait ? 190 : 0; // extra top offset
  const maxW = portrait ? 960 : 1650;
  const midLayout = portrait && tl.choices.some((c) => c.place === 'mid'); // loop Shorts layout
  const row1 = !!(tl as unknown as {look?: {chipsRow?: boolean}}).look?.chipsRow; // all choices on ONE row (keeps the set-up below clear)
  const hi = midLayout && (!!(tl as unknown as {look?: {wide?: unknown}}).look?.wide || !!(tl as unknown as {look?: {overlayHi?: boolean}}).look?.overlayHi); // wide-shot Shorts: overlays sit higher, the set-up gets the lower 55%
  const {fps} = useVideoConfig();
  const A = useAnim();
  const f = (t: number) => Math.round(t * fps);
  const texts = tl.texts.filter((x) => vt >= x.from && vt < x.to);
  const choice = tl.choices.find((x) => vt >= x.from && vt < x.to);
  const chip = tl.chips.find((x) => vt >= x.from && vt < x.to);
  const dia = tl.diagrams.find((x) => vt >= x.from && vt < x.to);
  const lastBeat = beats.filter((b) => b <= vt).pop() ?? -10;
  const beatPulse = Math.exp(-(vt - lastBeat) * 7);
  const whyOn = !!dia;

  return (
    <AbsoluteFill style={{fontFamily: UI, color: INK}}>
      {/* puzzle chip (pulses on the music's beats, from librosa) */}
      {chip && (
        <div style={{position: 'absolute', top: 40 + PT, right: portrait ? 150 : 48, background: INK, color: '#fff', fontFamily: DISPLAY, fontSize: 44, padding: '6px 22px', borderRadius: 16, transform: `scale(${1 + 0.06 * beatPulse})`, boxShadow: card, border: accent ? `6px solid ${accent}` : undefined}}>
          {chip.text}
        </div>
      )}

      {/* WHY panel backdrop + diagram */}
      {whyOn && dia && (
        <div style={{position: 'absolute', right: 40, top: portrait ? 800 : 100, width: portrait ? 1000 : 900, height: portrait ? 840 : 880, background: '#ffffff', borderRadius: 36, boxShadow: card, opacity: interpolate(vt, [dia.from, dia.from + 0.12, dia.to - 0.25, dia.to], [0, 1, 1, 0])}}>
          {accent && <div style={{position: 'absolute', left: 0, right: 0, top: 0, height: 14, background: accent, borderRadius: '36px 36px 0 0'}} />}
          {/* diagram fills everything under the text: 840 × 570 area, scaled up from the 780 × 430 drawing */}
          <div style={{position: 'absolute', left: 30, top: portrait ? 250 : 290, width: portrait ? 940 : 840, height: portrait ? 570 : 570, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
            <div style={{transform: `scale(${DIA_SCALE})`, transformOrigin: 'center center'}}>
              <Diagram type={dia.type} t={vt - dia.from} sim={sims[dia.puzzle]} colors={tl.puzzles.find((p) => p.id === dia.puzzle)!.colors} palette={DOMINO_COLORS} />
            </div>
          </div>
        </div>
      )}

      {texts.map((t, i) => {
        const a = A(vt, t.from, t.to);
        // pop: fully opaque from its first frame, with a quick scale punch (1.15 → 1)
        const s = t.pop ? 1 + 0.6 * (1 - a.s) : a.s;
        const o = t.pop ? interpolate(vt, [t.to - 0.22, t.to], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) : a.o;
        switch (t.kind) {
          case 'premise':
            // the key fact of the set-up, as a big glowing caption right under the set's dashed line (wide pause shot)
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'flex-start', alignItems: (t as {align?: string}).align === 'left' ? 'flex-start' : 'center', paddingLeft: (t as {align?: string}).align === 'left' ? 44 : 0, paddingTop: (t as {top?: number}).top ?? 960, opacity: o}}>
                <div style={{background: 'rgba(6,12,28,0.82)', border: '4px solid #ffffff', borderRadius: 30, padding: '14px 34px', boxShadow: '0 0 40px rgba(255,255,255,0.45)', transform: `scale(${0.9 + 0.1 * s})`, transformOrigin: (t as {align?: string}).align === 'left' ? 'left center' : 'center', maxWidth: (t as {maxW?: number}).maxW ?? 1000}}>
                  <div style={{fontFamily: DISPLAY, fontSize: 70, color: '#ffffff', textAlign: 'center', lineHeight: 1.05, textShadow: '0 0 18px rgba(255,255,255,0.8)'}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          case 'hook':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'flex-start', alignItems: 'center', paddingTop: 90 + PT, opacity: o}}>
                <div style={{background: 'rgba(14,20,36,0.9)', borderRadius: 30, padding: '20px 56px', boxShadow: '0 14px 50px rgba(0,0,0,.35)', transform: `scale(${0.85 + 0.15 * s})`, maxWidth: maxW}}>
                  <div style={{fontFamily: DISPLAY, fontSize: portrait ? 100 : 118, color: '#fff', textAlign: 'center', lineHeight: 1.04}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          case 'tag':
            return (
              <div key={i} style={{position: 'absolute', top: 44 + PT, left: 48, opacity: o, transform: `translateX(${(1 - s) * -200}px)`}}>
                <div style={{background: t.text.includes('BOSS') ? '#ff3c78' : '#2f80ed', color: '#fff', fontFamily: DISPLAY, fontSize: 52, padding: '6px 26px', borderRadius: 16, boxShadow: card, letterSpacing: 2}}>{t.text}</div>
              </div>
            );
          case 'question':
          case 'pause':
            if (t.center)
              // loop Shorts: the challenge, big and dark, mid-screen, at full strength from frame 0
              return (
                <AbsoluteFill key={i} style={{justifyContent: 'flex-start', alignItems: 'center', paddingTop: portrait ? 520 : 300, opacity: o}}>
                  <div style={hi ? {background: 'linear-gradient(180deg, rgba(14,34,58,0.86), rgba(6,16,32,0.92))', border: '3px solid rgba(120,232,255,0.55)', borderRadius: 34, padding: '22px 44px', boxShadow: '0 0 46px rgba(70,215,255,0.35), inset 0 2px 0 rgba(255,255,255,0.12)', maxWidth: 1000} : {background: 'rgba(11,10,30,0.92)', borderRadius: 34, padding: '22px 44px', boxShadow: card, maxWidth: portrait ? 1000 : 1600}}>
                    <div style={{fontFamily: DISPLAY, fontSize: portrait ? 112 : 120, textAlign: 'center', lineHeight: 1.04, color: hi ? '#7ff3ff' : '#fff', textShadow: hi ? '0 0 22px rgba(90,230,255,0.75)' : undefined}}>{t.text}</div>
                  </div>
                </AbsoluteFill>
              );
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'flex-start', alignItems: 'center', paddingTop: (t.kind === 'pause' ? (hi ? 0 : 120) : 150) + PT, opacity: o}}>
                <div style={{background: t.kind === 'pause' ? (hi ? 'linear-gradient(180deg, #ffe46a, #ffc21f)' : YEL) : '#fff', borderRadius: 30, padding: '18px 48px', boxShadow: hi && t.kind === 'pause' ? '0 0 40px rgba(255,200,40,0.55), 0 6px 0 #c98a00' : card, transform: `scale(${0.8 + 0.2 * s})`, maxWidth: portrait ? 980 : 1600}}>
                  <div style={{fontFamily: DISPLAY, fontSize: t.kind === 'pause' ? (portrait ? 96 : 112) : portrait ? 82 : 96, textAlign: 'center', lineHeight: 1.05, color: INK}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          case 'slowmo':
          case 'replay':
            return (
              <div key={i} style={{position: 'absolute', top: 44 + PT, left: 48, opacity: o, display: 'flex', alignItems: 'center', gap: 14, background: '#ff3c78', color: '#fff', padding: '8px 24px', borderRadius: 16, boxShadow: card}}>
                <div style={{width: 0, height: 0, borderTop: '16px solid transparent', borderBottom: '16px solid transparent', borderLeft: t.kind === 'replay' ? 'none' : '24px solid #fff', borderRight: t.kind === 'replay' ? '24px solid #fff' : 'none'}} />
                <span style={{fontFamily: DISPLAY, fontSize: 50, letterSpacing: 2}}>{t.text}</span>
              </div>
            );
          case 'winner':
          case 'winner2':
            return (
              <div key={i} style={{position: 'absolute', left: 0, right: 0, top: (t.kind === 'winner' ? (hi ? 20 : 150) : portrait ? (hi ? 230 : 420) : 330) + PT, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div
                  style={{
                    fontFamily: DISPLAY,
                    fontSize: t.kind === 'winner' ? (portrait ? 104 : 140) : portrait ? 66 : 64,
                    maxWidth: maxW,
                    textAlign: 'center',
                    textWrap: 'balance', // even lines: never a lone last word
                    color: t.kind === 'winner' ? '#fff' : INK,
                    background: t.kind === 'winner' ? '#14213d' : '#fff',
                    padding: t.kind === 'winner' ? '6px 50px' : '8px 34px',
                    borderRadius: 28,
                    boxShadow: card,
                    transform: `scale(${0.75 + 0.25 * s})`,
                  }}
                >
                  {t.kind === 'winner' ? (
                    <span style={{display: 'flex', alignItems: 'center', gap: 18}}>
                      <span style={{width: 150, height: 150, display: 'inline-block', margin: '-10px 0 -10px -30px'}}>
                        <Sequence from={f(t.from - 0.2)} layout="none">
                          <Lottie animationData={check as unknown as LottieAnimationData} loop={false} />
                        </Sequence>
                      </span>
                      {t.text}
                    </span>
                  ) : (
                    t.text
                  )}
                </div>
              </div>
            );
          case 'promise':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o}}>
                <div style={{background: 'rgba(14,20,36,0.88)', borderRadius: 30, padding: '20px 60px', transform: `scale(${0.85 + 0.15 * s})`, boxShadow: card}}>
                  <div style={{fontFamily: DISPLAY, fontSize: 112, color: t.text.includes('HARDEST') ? YEL : '#fff', textAlign: 'center'}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          case 'halfway':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o}}>
                <div style={{background: 'rgba(14,20,36,0.92)', borderRadius: 30, padding: '24px 64px', transform: `scale(${0.8 + 0.2 * s})`, border: `6px solid ${YEL}`}}>
                  <div style={{fontFamily: DISPLAY, fontSize: 104, color: '#fff', textAlign: 'center'}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          case 'scorecard':
          case 'comment':
          case 'tease':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o}}>
                <div style={{background: t.kind === 'comment' ? '#fff' : 'rgba(14,20,36,0.92)', color: t.kind === 'comment' ? INK : t.kind === 'tease' ? YEL : '#fff', borderRadius: 34, padding: '24px 64px', transform: `scale(${0.8 + 0.2 * s})`, boxShadow: card, maxWidth: portrait ? 980 : 1700}}>
                  <div style={{fontFamily: DISPLAY, fontSize: t.kind === 'scorecard' ? 140 : 112, textAlign: 'center', lineHeight: 1.05}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          case 'why-real':
            return (
              <div key={i} style={{position: 'absolute', right: 70, top: portrait ? 920 : 230, width: portrait ? 940 : 840, opacity: Math.min(1, s * 1.6) * (t.to >= (dia?.to ?? 0) - 0.01 ? o / Math.max(Math.min(1, s * 1.6), 1e-3) : 1), transform: `translateY(${(1 - s) * 30}px)`, display: 'flex', alignItems: 'center', gap: 22}}>
                <svg width={86} height={86} viewBox="0 0 86 86" style={{flex: 'none'}}>
                  <circle cx={43} cy={43} r={38} fill="#22b462" />
                  <ellipse cx={43} cy={43} rx={16} ry={38} fill="none" stroke="#fff" strokeWidth={5} />
                  <line x1={5} x2={81} y1={43} y2={43} stroke="#fff" strokeWidth={5} />
                  <line x1={12} x2={74} y1={24} y2={24} stroke="#fff" strokeWidth={4} />
                  <line x1={12} x2={74} y1={62} y2={62} stroke="#fff" strokeWidth={4} />
                </svg>
                <div style={{fontFamily: DISPLAY, fontSize: 68, lineHeight: 1.05, color: '#168a4a'}}>{t.text}</div>
              </div>
            );
          case 'whyHead':
            return (
              <div key={i} style={{position: 'absolute', right: 70, top: portrait ? 820 : 120, width: portrait ? 940 : 840, opacity: o}}>
                <div style={{fontFamily: DISPLAY, fontSize: 84, color: '#ff3c78'}}>{t.text}</div>
              </div>
            );
          case 'why':
            return (
              <div key={i} style={{position: 'absolute', right: 70, top: portrait ? 920 : 230, width: portrait ? 940 : 840, opacity: tl.texts.some((x) => (x.kind === 'why' || x.kind === 'why-real') && Math.abs(x.to - t.from) < 0.01) ? (t.to >= (dia?.to ?? 0) - 0.01 ? Math.min(1, o / Math.max(Math.min(1, s * 1.6), 1e-3)) : 1) : t.to >= (dia?.to ?? 0) - 0.01 ? o : Math.min(1, s * 1.6), transform: `translateY(${(1 - s) * 30}px)`}}>
                <div style={{fontFamily: DISPLAY, fontSize: 72, lineHeight: 1.05, color: INK}}>{t.text}</div>
              </div>
            );
          case 'score':
            return (
              <div key={i} style={{position: 'absolute', left: 0, right: 0, bottom: portrait ? 420 : 110, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{display: 'flex', alignItems: 'center', gap: 14, background: INK, color: YEL, borderRadius: 36, padding: '10px 56px 10px 16px', boxShadow: card, transform: `scale(${0.7 + 0.3 * s})`}}>
                  <div style={{width: 170, height: 170}}>
                    <Sequence from={f(t.from)} layout="none">
                      <Lottie animationData={coin as unknown as LottieAnimationData} loop={false} />
                    </Sequence>
                  </div>
                  <span style={{fontFamily: DISPLAY, fontSize: portrait ? 92 : 120}}>{t.text}</span>
                </div>
              </div>
            );
          case 'end':
          case 'next':
            return (
              <AbsoluteFill key={i} style={{justifyContent: (t as {top?: number}).top !== undefined ? 'flex-start' : 'center', alignItems: 'center', paddingTop: (t as {top?: number}).top ?? 0, opacity: o}}>
                <div style={{background: t.kind === 'next' ? INK : '#fff', color: t.kind === 'next' ? YEL : INK, borderRadius: 34, padding: '24px 60px', boxShadow: card, transform: `scale(${0.8 + 0.2 * s})`, maxWidth: portrait ? 980 : 1700}}>
                  <div style={{fontFamily: DISPLAY, fontSize: portrait ? 96 : 120, textAlign: 'center', lineHeight: 1.05}}>{t.text}</div>
                </div>
              </AbsoluteFill>
            );
          default:
            return null;
        }
      })}

      {/* choices: full cards while choosing, letter badges during the countdown and race */}
      {choice &&
        (() => {
          const compact = vt >= choice.compactAt;
          const outO = interpolate(vt, [choice.to - 0.2, choice.to], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
          return (
            <div style={{position: 'absolute', left: 0, right: 0, ...(choice.place === 'mid' ? {top: portrait ? (hi ? 600 : 720) : 380} : {bottom: (compact ? 50 : 70) + (portrait ? 330 : 0)}), display: 'flex', flexDirection: 'row', padding: portrait ? (row1 ? '0 20px' : '0 40px') : 0, alignItems: 'center', justifyContent: 'center', gap: compact ? 22 : choice.place === 'mid' ? (row1 ? 18 : 40) : portrait ? 16 : 40, flexWrap: row1 ? 'nowrap' : portrait ? 'wrap' : 'nowrap', opacity: outO}}>
              {choice.items.map((it, k) => {
                const at = choice.from + (choice.place === 'mid' ? 0.05 : 0.35) + k * ((choice as {step?: number}).step ?? 0.55);
                if (vt < at) return null;
                const s = spring({frame: Math.round((vt - at) * fps), fps, config: {damping: 11, stiffness: 190}});
                return compact ? (
                  <div key={it.key} style={{width: 96, height: 96, borderRadius: 48, background: it.color, color: '#fff', fontFamily: DISPLAY, fontSize: 62, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '6px solid #fff', boxShadow: card}}>
                    {it.key}
                  </div>
                ) : hi ? (
                  <div key={it.key} style={{display: 'flex', alignItems: 'center', gap: row1 ? 12 : 18, background: `linear-gradient(180deg, ${it.color}, ${it.color}cc)`, borderRadius: 30, padding: row1 ? '7px 22px 7px 8px' : '8px 30px 8px 10px', border: '3px solid rgba(255,255,255,0.55)', boxShadow: `0 0 34px ${it.color}99, 0 6px 0 rgba(0,0,0,0.35)`, transform: `scale(${s}) translateY(${(1 - s) * 40}px)`}}>
                    <div style={{width: row1 ? 78 : 96, height: row1 ? 78 : 96, borderRadius: 60, background: 'rgba(10,20,36,0.35)', border: '3px solid rgba(255,255,255,0.6)', color: lum(it.color) > 0.6 ? INK : '#fff', fontFamily: DISPLAY, fontSize: row1 ? 56 : 70, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>{it.key}</div>
                    <div style={{fontFamily: DISPLAY, fontSize: row1 ? 62 : 78, color: lum(it.color) > 0.6 ? INK : '#fff', textShadow: lum(it.color) > 0.6 ? undefined : '0 2px 6px rgba(0,0,0,0.35)'}}>{it.label}</div>
                  </div>
                ) : (
                  <div key={it.key} style={{display: 'flex', alignItems: 'center', gap: 22, background: '#fff', borderRadius: 30, padding: portrait ? '8px 26px 8px 10px' : '16px 40px 16px 16px', boxShadow: card, transform: `scale(${s}) translateY(${(1 - s) * 40}px)`, borderBottom: `10px solid ${it.color}`}}>
                    <div style={{width: choice.place === 'mid' ? 100 : portrait ? 76 : 110, height: choice.place === 'mid' ? 100 : portrait ? 76 : 110, borderRadius: 60, background: it.color, color: '#fff', fontFamily: DISPLAY, fontSize: 74, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>{it.key}</div>
                    <div style={{fontFamily: DISPLAY, fontSize: choice.place === 'mid' ? 80 : portrait ? 56 : 78, color: INK}}>{it.label}</div>
                  </div>
                );
              })}
            </div>
          );
        })()}

      {/* 3-2-1 countdown (tournament Lottie ring) */}
      {tl.countdown.map((c, i) => (
        <Sequence key={`cd${i}`} from={f(c.t)} durationInFrames={f(0.95)} layout="none">
          {/* loop Shorts: a smaller ring between "PAUSE AND PICK!" and the answer pills, clear of the object */}
          <AbsoluteFill style={midLayout ? {alignItems: 'center', justifyContent: 'flex-start', paddingTop: hi ? 330 : 440} : {justifyContent: 'center', alignItems: 'center', paddingTop: 120}}>
            <div style={{position: 'relative', width: midLayout ? 260 : 460, height: midLayout ? 260 : 460}}>
              {hi ? (
                <svg width={260} height={260} style={{position: 'absolute', inset: 0, overflow: 'visible', filter: 'drop-shadow(0 0 16px rgba(255,205,50,0.85))'}}>
                  <circle cx={130} cy={130} r={104} fill="rgba(8,16,30,0.82)" />
                  <circle cx={130} cy={130} r={112} fill="none" stroke="rgba(255,210,63,0.25)" strokeWidth={14} />
                  <circle cx={130} cy={130} r={112} fill="none" stroke="#ffd23f" strokeWidth={14} strokeLinecap="round" strokeDasharray={2 * Math.PI * 112} strokeDashoffset={2 * Math.PI * 112 * Math.min(1, Math.max(0, (vt - c.t) / 0.95))} transform="rotate(-90 130 130)" />
                </svg>
              ) : (
                <div style={{position: 'absolute', inset: 0}}>
                  <Lottie animationData={ring as unknown as LottieAnimationData} loop={false} />
                </div>
              )}
              <div style={{position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: DISPLAY, fontSize: midLayout ? 120 : 210, color: '#fff', textShadow: hi ? '0 0 18px rgba(255,210,63,0.9)' : undefined}}>{c.n}</div>
            </div>
          </AbsoluteFill>
        </Sequence>
      ))}

    </AbsoluteFill>
  );
};
