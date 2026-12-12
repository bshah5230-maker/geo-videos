// HUD overlays: Lottie (our own JSON) + Remotion text. Everything keys off video time.
import React from 'react';
import * as THREE from 'three';
import {Lottie, LottieAnimationData} from '@remotion/lottie';
import {AbsoluteFill, interpolate, Sequence, useVideoConfig} from 'remotion';
import ring from './lottie/countdown_ring.json';
import banner from './lottie/banner_swipe.json';
import crown from './lottie/crown.json';
import pulse from './lottie/counter_pulse.json';
import type {Loaded} from './data';
import {actAtVideo, isSlow, leaderAt, simTimeAt, survivorsAt} from './data';
import type {CamState} from './camera';
import type {V3} from './types';

const FONT = "'Inter', 'DejaVu Sans', 'Helvetica Neue', Arial, sans-serif";
const GOLD = '#ffcf4a';
const ARCH: Record<string, string> = {sprinter: 'Adult Sprinter', chibi: 'Mini Chibi Runner', walker: '6-Legged Walker', buggy: 'Stunt Buggy'};
const shadow = '0 3px 16px rgba(0,0,0,.8)';

const project = (p: V3, c: CamState, w: number, h: number): [number, number, boolean] => {
  const cam = new THREE.PerspectiveCamera(c.fov, w / h, 0.1, 700);
  cam.position.set(...c.pos);
  cam.lookAt(...c.target);
  cam.updateMatrixWorld();
  const v = new THREE.Vector3(...p).project(cam);
  return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1];
};

export const Hud: React.FC<{L: Loaded; vt: number; cam: CamState; leaderPos: V3 | null}> = ({L, vt, cam, leaderPos}) => {
  const {fps, width: W, height: H} = useVideoConfig();
  const {sim, events} = L;
  const act = actAtVideo(sim, vt);
  const st = simTimeAt(sim, vt);
  const evs = events.events;
  const f = (t: number) => Math.round(t * fps);
  const slow = isSlow(sim, vt);
  
  const leader = leaderAt(L, st);
  const racing = st >= act.raceStart && st < act.s1 - 0.05;
  const winnerEv = evs.find((e) => e.type === 'finish' && e.place === 1) ?? evs.find((e) => e.type === 'winner');
  const winnerAt = winnerEv ? winnerEv.vt + 0.4 : sim.videoDuration;
  // The final cut is logged at the act's last frame; show the champion as the last survivor.
  const survivors = winnerEv && vt >= winnerAt ? 1 : survivorsAt(L, vt);

  return (
    <AbsoluteFill style={{fontFamily: FONT, color: '#f5f2ea'}}>
      {/* Act transition flash (GSAP-driven) */}
      {cam.flash > 0.001 && <AbsoluteFill style={{background: '#fff', opacity: cam.flash * 0.55}} />}

      {/* Countdown 3-2-1-GO */}
      {evs
        .filter((e) => e.type === 'countdown' || e.type === 'go')
        .map((e, i) => (
          <Sequence key={`cd${i}`} from={f(e.vt)} durationInFrames={f(e.type === 'go' ? 1.0 : 0.95)} layout="none">
            <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
              <div style={{position: 'absolute', width: 520, height: 520}}>
                <Lottie animationData={ring as unknown as LottieAnimationData} loop={false} />
              </div>
              <div style={{fontSize: e.type === 'go' ? 210 : 230, fontWeight: 900, color: e.type === 'go' ? GOLD : '#fff', textShadow: shadow, letterSpacing: 4}}>
                {e.type === 'go' ? 'GO!' : e.n}
              </div>
            </AbsoluteFill>
          </Sequence>
        ))}
      {vt < 3.2 && (
        <div style={{position: 'absolute', top: 70, width: '100%', textAlign: 'center', opacity: interpolate(vt, [0, 0.4, 2.8, 3.2], [0, 1, 1, 0])}}>
          <div style={{fontSize: 40, fontWeight: 800, letterSpacing: 6, textShadow: shadow}}>16 CONTENDERS · 4 ARCHETYPES · 4 ACTS</div>
          <div style={{fontSize: 26, opacity: 0.85, marginTop: 8, textShadow: shadow}}>Sprinters · Chibi Runners · 6-Legged Walkers · Stunt Buggies</div>
        </div>
      )}

      {/* Act banners */}
      {sim.acts.map((a) => {
        const start = a.i === 0 ? 3.4 : a.v0 + 0.15;
        return (
          <Sequence key={`ab${a.i}`} from={f(start)} durationInFrames={f(2.5)} layout="none">
            <BannerText a={a} start={start} vt={vt} />
          </Sequence>
        );
      })}

      {/* Survivor counter */}
      <div style={{position: 'absolute', top: 46, right: 64, textAlign: 'right', textShadow: shadow}}>
        <div style={{fontSize: 24, letterSpacing: 4, opacity: 0.85}}>SURVIVORS</div>
        <div style={{fontSize: 96, fontWeight: 900, lineHeight: 1, color: survivors <= 4 ? GOLD : '#fff'}}>{survivors}</div>
      </div>
      {evs
        .filter((e) => e.type === 'eliminated')
        .map((e, i) => (
          <Sequence key={`cp${i}`} from={f(e.vt)} durationInFrames={f(0.6)} layout="none">
            <div style={{position: 'absolute', top: 10, right: 20, width: 220, height: 220}}>
              <Lottie animationData={pulse as unknown as LottieAnimationData} loop={false} />
            </div>
          </Sequence>
        ))}
      <div style={{position: 'absolute', top: 50, left: 64, textShadow: shadow, opacity: vt < 3.3 ? 0 : 1}}>
        <div style={{fontSize: 22, letterSpacing: 4, opacity: 0.8}}>{act.title}</div>
        <div style={{fontSize: 30, fontWeight: 800}}>{act.name.toUpperCase()}</div>
        <div style={{fontSize: 20, opacity: 0.75}}>
          {act.gravity !== 1 ? `${act.gravity}× gravity · ` : ''}top {act.cutTo === 1 ? '1 wins' : `${act.cutTo} advance`}
        </div>
      </div>

      {/* Leader crown + tag */}
      {racing && leader !== null && leaderPos && vt < winnerAt + 0.1 && (() => {
        const [x, y, ok] = project([leaderPos[0], leaderPos[1] + 1.6, leaderPos[2]], cam, W, H);
        if (!ok) return null;
        return (
          <div style={{position: 'absolute', left: x - 45, top: y - 95, width: 90, height: 90}}>
            <Lottie animationData={crown as unknown as LottieAnimationData} loop />
          </div>
        );
      })()}
      {racing && leader !== null && (
        <div style={{position: 'absolute', bottom: 56, right: 64, textAlign: 'right', textShadow: shadow}}>
          <div style={{fontSize: 22, letterSpacing: 4, color: GOLD}}>LEADER</div>
          <div style={{fontSize: 44, fontWeight: 900}}>{sim.racers[leader].name.toUpperCase()}</div>
          <div style={{fontSize: 22, opacity: 0.85}}>{ARCH[sim.racers[leader].archetype]}</div>
        </div>
      )}

      {/* Slow-mo tag */}
      {slow && (
        <div style={{position: 'absolute', top: 60, width: '100%', textAlign: 'center'}}>
          <span style={{fontSize: 34, fontWeight: 900, letterSpacing: 8, background: 'rgba(0,0,0,.55)', padding: '8px 22px', color: slow.slow.kind === 'photo_finish' ? GOLD : '#fff'}}>
            {slow.slow.kind === 'photo_finish' ? 'PHOTO FINISH' : 'BIG HIT'} · 0.35×
          </span>
        </div>
      )}

      {/* Elimination feed */}
      <div style={{position: 'absolute', bottom: 56, left: 64, textShadow: shadow}}>
        {evs
          .filter((e) => e.type === 'eliminated' && e.vt <= vt && vt - e.vt < 3.2)
          .slice(-4)
          .map((e, i) => (
            <div key={i} style={{fontSize: 28, fontWeight: 700, opacity: interpolate(vt - e.vt, [0, 0.2, 2.8, 3.2], [0, 1, 1, 0])}}>
              <span style={{color: '#ff4d6d'}}>✕ </span>
              {sim.racers[e.racer!].name.toUpperCase()}
              <span style={{opacity: 0.7, fontWeight: 500}}> · {e.reason === 'fell' ? 'knocked out' : `cut (#${e.rank})`}</span>
            </div>
          ))}
      </div>

      {/* Winner card */}
      {winnerEv && vt >= winnerAt && (
        <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', background: `rgba(0,0,0,${interpolate(vt - winnerAt, [0, 0.5], [0, 0.45], {extrapolateRight: 'clamp'})})`}}>
          <div style={{width: 220, height: 220}}>
            <Lottie animationData={crown as unknown as LottieAnimationData} loop />
          </div>
          <div style={{fontSize: 40, letterSpacing: 10, color: GOLD, textShadow: shadow}}>WINNER</div>
          <div style={{fontSize: 140, fontWeight: 900, lineHeight: 1, textShadow: shadow}}>{sim.racers[winnerEv.racer!].name.toUpperCase()}</div>
          <div style={{fontSize: 34, opacity: 0.9, marginTop: 10, textShadow: shadow}}>{ARCH[sim.racers[winnerEv.racer!].archetype]}</div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

const BannerText: React.FC<{a: Loaded['sim']['acts'][number]; start: number; vt: number}> = ({a, start, vt}) => {
  const lt = vt - start;
  const x = interpolate(lt, [0, 0.25, 2.15, 2.45], [-1400, 0, 0, 2200], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
      <div style={{position: 'absolute', width: 1700, height: 300, top: 170}}>
        <Lottie animationData={banner as unknown as LottieAnimationData} loop={false} />
      </div>
      <div style={{position: 'absolute', top: 228, transform: `translateX(${x}px)`, textAlign: 'center'}}>
        <span style={{fontSize: 34, color: GOLD, letterSpacing: 10, fontWeight: 800}}>{a.title}</span>
        <span style={{fontSize: 64, fontWeight: 900, marginLeft: 26, letterSpacing: 2}}>{a.name.toUpperCase()}</span>
        <div style={{fontSize: 32, opacity: 0.85, letterSpacing: 4}}>{a.sub.toUpperCase()}</div>
      </div>
    </AbsoluteFill>
  );
};
