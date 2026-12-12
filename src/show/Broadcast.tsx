// Broadcast graphics: hook card, name tags, title card, marks/set/go, scoreboard with race
// clock, tease pills, pop-ups, replay tag and cliffhanger cards. Big type for phones.
import React from 'react';
import * as THREE from 'three';
import {AbsoluteFill, interpolate, spring, useVideoConfig} from 'remotion';
import type {ShowConfig, ShowText} from './types';
import type {Choreo} from './choreo';
import type {CamState} from './Show';
import type {Athlete} from './Athletes';

const DISPLAY = "'Anton', 'Inter', sans-serif";
const UI = "'Inter', 'DejaVu Sans', sans-serif";
const YELLOW = '#ffd23f';
const shadow = '0 4px 18px rgba(0,0,0,.55)';

const project = (p: THREE.Vector3, cam: CamState, w: number, h: number) => {
  const c = new THREE.PerspectiveCamera(cam.fov, w / h, 0.1, 600);
  c.position.set(...cam.pos);
  c.lookAt(...cam.target);
  c.updateMatrixWorld();
  const v = p.clone().project(c);
  return {x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, ok: v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05};
};

const pop = (vt: number, t: ShowText, fps: number) => {
  const inn = spring({frame: Math.round((vt - t.from) * fps), fps, config: {damping: 12, stiffness: 160}});
  const out = interpolate(vt, [t.to - 0.25, t.to], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return {s: inn, o: Math.min(1, inn * 1.5) * out};
};

export const Broadcast: React.FC<{c: ShowConfig; ch: Choreo; vt: number; st: number; replay: boolean; cam: CamState; athletes: Athlete[]}> = ({
  c,
  ch,
  vt,
  st,
  replay,
  cam,
  athletes,
}) => {
  const {fps, width: W, height: H} = useVideoConfig();
  const active = c.texts.filter((t) => vt >= t.from && vt < t.to);
  const byId = Object.fromEntries(c.racers.map((r) => [r.id, r]));
  const raceOn = st >= c.gun;
  const clock = Math.max(0, st - c.gun);
  const lead = ch.leaders(st);

  return (
    <AbsoluteFill style={{fontFamily: UI, color: '#fff'}}>
      {/* Scoreboard (after the gun, not during the hook/replay) */}
      {raceOn && !replay && (
        <div style={{position: 'absolute', top: 36, left: 40, display: 'flex', flexDirection: 'column', gap: 6, textShadow: 'none'}}>
          <div style={{display: 'flex', alignItems: 'stretch', boxShadow: shadow}}>
            <div style={{background: '#0b3d91', padding: '8px 18px', fontFamily: DISPLAY, fontSize: 34, letterSpacing: 1}}>{c.title}</div>
            <div style={{background: YELLOW, color: '#111', padding: '8px 16px', fontFamily: DISPLAY, fontSize: 34}}>{c.heat}</div>
            <div style={{background: '#111', padding: '8px 18px', fontFamily: UI, fontWeight: 900, fontSize: 34, fontVariantNumeric: 'tabular-nums'}}>
              {clock.toFixed(2)}
            </div>
          </div>
          {lead.slice(0, 3).map(({r}, i) => (
            <div key={r.id} style={{display: 'flex', alignItems: 'center', background: 'rgba(10,14,24,.82)', width: 430, fontSize: 28, fontWeight: 700}}>
              <div style={{width: 44, textAlign: 'center', background: i === 0 ? YELLOW : '#2b3245', color: i === 0 ? '#111' : '#fff', fontWeight: 900, padding: '4px 0'}}>{i + 1}</div>
              <div style={{width: 10, alignSelf: 'stretch', background: r.colors.top}} />
              <div style={{padding: '4px 12px', flex: 1}}>
                #{r.bib} {r.name.toUpperCase()}
              </div>
              <div style={{padding: '4px 12px', opacity: 0.8, fontSize: 24}}>AGE {r.age}</div>
            </div>
          ))}
        </div>
      )}
      {replay && (
        <div style={{position: 'absolute', top: 40, left: 40, display: 'flex', boxShadow: shadow}}>
          <div style={{background: '#e63946', padding: '8px 22px', fontFamily: DISPLAY, fontSize: 46, letterSpacing: 2}}>REPLAY</div>
          <div style={{background: '#111', padding: '8px 18px', fontFamily: DISPLAY, fontSize: 46}}>0.35×</div>
        </div>
      )}

      {active.map((t, i) => {
        const {s, o} = pop(vt, t, fps);
        switch (t.kind) {
          case 'hook':
            return (
              <AbsoluteFill key={i} style={{alignItems: 'center', paddingTop: 70, opacity: o}}>
                <div
                  style={{
                    fontFamily: DISPLAY,
                    fontSize: 104,
                    lineHeight: 1.02,
                    textAlign: 'center',
                    maxWidth: 1500,
                    transform: `scale(${0.85 + 0.15 * s})`,
                    textShadow: '0 6px 0 #000, 0 10px 30px rgba(0,0,0,.6)',
                  }}
                >
                  {t.text.split('|').map((line, k) => (
                    <div key={k} style={{color: k === 1 ? YELLOW : '#fff'}}>
                      {line}
                    </div>
                  ))}
                </div>
              </AbsoluteFill>
            );
          case 'lower':
            return (
              <div key={i} style={{position: 'absolute', left: 0, right: 0, bottom: 90, display: 'flex', justifyContent: 'center', opacity: o}}>
                <div style={{transform: `translateY(${(1 - s) * 60}px)`, textAlign: 'center'}}>
                  <div style={{fontFamily: DISPLAY, fontSize: 120, letterSpacing: 4, textShadow: '0 6px 0 #0b3d91, 0 12px 30px rgba(0,0,0,.5)'}}>{t.text}</div>
                  {t.sub && <div style={{display: 'inline-block', background: YELLOW, color: '#111', fontWeight: 900, fontSize: 40, padding: '6px 26px', marginTop: 6}}>{t.sub}</div>}
                </div>
              </div>
            );
          case 'marks':
          case 'go':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o}}>
                <div
                  style={{
                    fontFamily: DISPLAY,
                    fontSize: t.kind === 'go' ? 260 : 130,
                    color: t.kind === 'go' ? YELLOW : '#fff',
                    transform: `scale(${t.kind === 'go' ? 0.6 + 0.4 * s : 0.9 + 0.1 * s})`,
                    textShadow: '0 8px 0 #000, 0 14px 40px rgba(0,0,0,.55)',
                    letterSpacing: 4,
                  }}
                >
                  {t.text}
                </div>
              </AbsoluteFill>
            );
          case 'tease':
            return (
              <div key={i} style={{position: 'absolute', right: 40, top: 150, opacity: o, transform: `translateX(${(1 - s) * 500}px)`}}>
                <div style={{background: YELLOW, color: '#111', fontWeight: 900, fontSize: 44, padding: '12px 26px', borderRadius: 14, boxShadow: shadow}}>{t.text}</div>
                {t.sub && <div style={{marginTop: 8, textAlign: 'right', fontSize: 30, fontWeight: 700, textShadow: shadow}}>{t.sub}</div>}
              </div>
            );
          case 'popup':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', opacity: o}}>
                <div
                  style={{
                    fontFamily: DISPLAY,
                    fontSize: 200,
                    color: '#ff3b6b',
                    transform: `rotate(-8deg) scale(${0.5 + 0.5 * s})`,
                    textShadow: '0 0 0 #fff, 6px 6px 0 #fff, 0 16px 40px rgba(0,0,0,.5)',
                  }}
                >
                  {t.text}
                </div>
              </AbsoluteFill>
            );
          case 'replay':
            return (
              <div key={i} style={{position: 'absolute', left: 0, right: 0, bottom: 80, textAlign: 'center', opacity: o}}>
                <span style={{background: 'rgba(10,14,24,.85)', fontWeight: 900, fontSize: 50, padding: '10px 28px', boxShadow: shadow}}>{t.text}</span>
              </div>
            );
          case 'cliff':
          case 'next':
            return (
              <AbsoluteFill key={i} style={{justifyContent: 'center', alignItems: 'center', background: `rgba(0,0,0,${0.35 * o})`, opacity: o}}>
                <div style={{fontFamily: DISPLAY, fontSize: t.kind === 'cliff' ? 120 : 96, textAlign: 'center', maxWidth: 1600, transform: `scale(${0.9 + 0.1 * s})`, textShadow: '0 6px 0 #000'}}>
                  {t.text.split('|').map((line, k) => (
                    <div key={k} style={{color: k === 1 ? YELLOW : '#fff'}}>
                      {line}
                    </div>
                  ))}
                </div>
                {t.sub && <div style={{marginTop: 18, fontSize: 40, fontWeight: 900, color: YELLOW}}>{t.sub}</div>}
              </AbsoluteFill>
            );
          default:
            return null;
        }
      })}

      {/* Name tags over the hook rivals */}
      {active
        .filter((t) => t.kind === 'hook')
        .flatMap(() => c.shots.find((s) => s.kind === 'hook')?.focus ?? [])
        .map((id, k) => {
          const a = athletes.find((x) => x.racer.id === id);
          const r = byId[id];
          if (!a) return null;
          const hp = a.head.getWorldPosition(new THREE.Vector3());
          hp.y += 0.45 * (r.scale ?? 1);
          const p = project(hp, cam, W, H);
          if (!p.ok) return null;
          return (
            <div key={id} style={{position: 'absolute', left: p.x, top: H - 60, transform: 'translate(-50%,-100%)', textAlign: 'center'}}>
              <div style={{background: r.colors.top, color: '#111', fontFamily: DISPLAY, fontSize: 52, padding: '4px 20px', boxShadow: shadow}}>#{r.bib} {r.name.toUpperCase()}</div>
              <div style={{background: '#111', fontWeight: 900, fontSize: 40, padding: '2px 16px', display: 'inline-block'}}>AGE {r.age}</div>
            </div>
          );
        })}
    </AbsoluteFill>
  );
};
