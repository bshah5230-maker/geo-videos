// Build the video timeline for a puzzle episode from its story file + simulation results.
//
//   npx tsx tools/puzzles/timeline.ts <episode.json> <simDir> <out timeline.json>
//
// Per puzzle: QUESTION → CHOICES → PAUSE (3-2-1) → SLOW-MO REVEAL → REPLAY (2nd angle) →
// WINNER ✅ → WHY (one line at a time + diagram) → SCORE. Fails if more than 8 words of
// overlay text are ever on screen at once (3D letter labels on objects are not counted).
import fs from 'node:fs';
import path from 'node:path';
import type {ChoiceCue, Segment, SimData, SimMap, TextCue, Timeline} from '../../src/puzzles/types';
import {countWords, DIAGRAM_WORDS} from '../../src/puzzles/types';

const [epPath, simDir, outPath] = process.argv.slice(2);
if (!epPath || !simDir || !outPath) throw new Error('usage: timeline.ts <episode.json> <simDir> <out.json>');
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const sims: Record<string, SimData> = {};
for (const pz of [...ep.puzzles, ...(ep.teaser ? [ep.teaser] : [])]) sims[pz.id] = JSON.parse(fs.readFileSync(path.join(simDir, `${pz.id}.json`), 'utf8'));

const T = {question: 3.4, question2: 2.8, setup: 0, choices: 4.6, pause: 4.0, winner: 3.0, whyLine: 3.1, whyIntro: 0.3, score: 3.0, endLine: 2.3, ...(ep.timing ?? {})};
const COLORS: string[] = ep.choiceColors ?? ['#ff5a5f', '#2f80ed', '#ffb703'];
// Coloured studio per episode (never plain white): every episode file must define one.
const st0 = ep.studio;
if (!st0?.top || !st0?.horizon || !st0?.floor) throw new Error('episode.studio {name, top, horizon, floor} is required');
{
  const hsl = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
    return {s, l};
  };
  for (const k of ['top', 'horizon', 'floor']) {
    const {s, l} = hsl(st0[k]);
    if (s < 0.2 || l > 0.9) throw new Error(`studio.${k} ${st0[k]} is too close to white/grey (saturation ${s.toFixed(2)}, lightness ${l.toFixed(2)})`);
  }
}
const tl: Timeline = {
  id: ep.id,
  studio: st0, acts: ep.acts ?? [], fps: ep.fps ?? 30, duration: 0, segments: [], simMaps: [], texts: [], choices: [], countdown: [], diagrams: [],
  checks: [], coins: [], chips: [], sfx: [], puzzles: [],
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
let t = 0;
const seg = (kind: Segment['kind'], dur: number, puzzle: string | null, index: number) => {
  const s = {from: r3(t), to: r3(t + dur), kind, puzzle, index};
  tl.segments.push(s);
  t += dur;
  return s;
};
// pop = appears at full strength instantly (no fade-in): answers, WHY lines, a Short's first question
const text = (from: number, to: number, kind: TextCue['kind'], s: string, pop = false) => tl.texts.push({from: r3(from), to: r3(to), kind, text: s, ...(pop ? {pop: true} : {})});
const simStatic = (s: Segment, puzzle: string, st: number) => tl.simMaps.push({from: s.from, to: s.to, puzzle, pts: [[s.from, st], [s.to, st]]});
const lastFinish = (pz: string) => Math.max(...sims[pz].events.filter((e) => e.type === 'finish' || e.type === 'impact').map((e) => e.t));
const endState = (pz: string) => (sims[pz].frames - 1) / sims[pz].hz;

// ---------------------------------------------------------------- hook (teaser of the boss)
if (ep.hook) {
  const h = ep.hook;
  const dur = (h.to - h.from) / h.speed;
  const s = seg('hook', dur, h.puzzle, 0);
  tl.simMaps.push({from: s.from, to: s.to, puzzle: h.puzzle, pts: [[s.from, h.from], [s.to, h.to]]});
  const half = s.from + dur * 0.55;
  text(s.from + 0.15, half, 'hook', h.lines[0]);
  text(half, s.to - 0.1, 'hook', h.lines[1]);
  tl.sfx.push({t: s.from + 0.1, type: 'whoosh'}, {t: half, type: 'pop'});
}

// ---------------------------------------------------------------- intro: promise the payoff
if (ep.intro?.lines?.length) {
  const lines: string[] = ep.intro.lines;
  const per = 2.4;
  const s = seg('promise', lines.length * per + 0.4, ep.puzzles[0].id, 0);
  simStatic(s, ep.puzzles[0].id, 0);
  lines.forEach((l, k) => {
    text(s.from + 0.2 + k * per, k === lines.length - 1 ? s.to - 0.05 : s.from + 0.2 + (k + 1) * per, 'promise', l);
    tl.sfx.push({t: s.from + 0.2 + k * per, type: k ? 'pop' : 'whoosh'});
  });
}

// ---------------------------------------------------------------- puzzles
let score = 0;
ep.puzzles.forEach((pz: Record<string, any>, i: number) => {
  const n = i + 1;
  const colors: Record<string, string> = {};
  pz.choices.forEach((c: {key: string}, k: number) => (colors[c.key] = COLORS[k]));
  tl.puzzles.push({id: pz.id, sim: pz.sim, answer: pz.answer, colors});
  const chipStart = t;
  // ---------------- LOOP SHORT: in motion from frame 0 → freeze before the result → pause and
  // pick → reveal at the very end (with the physics line) → the video loops back to frame 0
  if (ep.layout === 'loop') {
    const L = pz.loop; // {start, freeze, end, question, why}
    const bs = seg('hook', T.build, pz.id, n);
    tl.simMaps.push({from: bs.from, to: bs.to, puzzle: pz.id, pts: [[bs.from, L.start], [bs.to, L.freeze]]});
    tl.sfx.push({t: 0, type: 'hit'}, L.pullback ? {t: 0, type: 'pullback'} : {t: 0.02, type: 'whoosh'});
    const ps = seg('pause', T.pause, pz.id, n);
    simStatic(ps, pz.id, L.freeze);
    // the challenge: big, centred, full strength from frame 0, through the build-up
    tl.texts.push({from: 0, to: r3(bs.to), kind: 'question', text: L.question, pop: true, center: true});
    if (L.pauseText !== false) text(ps.from, ps.to, 'pause', 'PAUSE AND PICK!', true); // a Short may drop it (the countdown says it)
    // the set-up's key fact, readable on a phone, while the viewer picks
    if (L.premise) tl.texts.push({from: r3(ps.from + 0.15), to: r3(ps.to), kind: 'premise', text: L.premise, pop: true, ...(L.premiseTop ? {top: L.premiseTop} : {}), ...(L.premiseAlign ? {align: L.premiseAlign} : {}), ...(L.premiseMaxW ? {maxW: L.premiseMaxW} : {})} as never);
    tl.sfx.push({t: ps.from, type: 'pop', gain: 0.8});
    const step = Math.min(1, (T.pause - 0.75) / 3);
    [3, 2, 1].forEach((k, j) => {
      tl.countdown.push({t: r3(ps.from + 0.7 + j * step), n: k});
      tl.sfx.push({t: ps.from + 0.7 + j * step, type: 'tick'});
    });
    // reveal pieces run back to back; a piece with shot 'face' becomes its own close-up segment (rider's face)
    let st = L.freeze;
    let rs: Segment | null = null;
    for (const w of L.reveal) {
      const kind = w.shot === 'face' ? 'face' : 'reveal';
      const sg = seg(kind, (w.to - st) / w.speed, pz.id, n);
      tl.simMaps.push({from: sg.from, to: sg.to, puzzle: pz.id, pts: [[sg.from, st], [sg.to, w.to]]});
      if (!rs) rs = sg;
      st = w.to;
    }
    rs = rs!;
    tl.sfx.push({t: rs.from, type: 'start'});
    // key moment at FULL speed first (rewatch rule): only a slowed reveal gets the SLOW MOTION tag
    if (L.reveal[0].speed < 0.95) text(rs.from + 0.1, rs.to, 'slowmo', 'SLOW MOTION');
    // optional replay: a quick cut to a second angle (cinematic look), before the answer text
    if (L.replay) {
      // optional tail: the replay runs on at its own speed (e.g. full speed after the slow-mo, to show the landing honestly)
      const tail = L.replay.tail as {to: number; speed: number} | undefined;
      const slowDur = (L.replay.to - L.replay.from) / L.replay.speed;
      const rp: [number, number][] = [[r3(t), L.replay.from]];
      const rpl = seg('replay', slowDur + (tail ? (tail.to - L.replay.to) / tail.speed : 0), pz.id, n);
      rp.push([r3(rpl.from + slowDur), L.replay.to]);
      if (tail) rp.push([r3(rpl.to), tail.to]);
      tl.simMaps.push({from: rpl.from, to: rpl.to, puzzle: pz.id, pts: rp});
      text(rpl.from + 0.05, rpl.to, 'replay', L.replay.speed < 0.95 ? 'SLOW-MO REPLAY' : 'REPLAY');
      tl.sfx.push({t: rpl.from, type: 'whoosh', gain: 0.7});
    }
    const ws = seg('winner', T.winner, pz.id, n);
    const settle = L.winnerAt ?? Math.min(endState(pz.id), Math.max(st, lastFinish(pz.id)) + 0.4); // loop Shorts may hold the answer on a chosen moment
    if (L.winnerPlay)
      // the answer plays over live action: the sim keeps running from where the reveal stopped
      tl.simMaps.push({from: ws.from, to: ws.to, puzzle: pz.id, pts: [[ws.from, L.winnerPlay.from ?? st], [ws.to, (L.winnerPlay.from ?? st) + T.winner * L.winnerPlay.speed]]}); // may pick up a little later (it's a cut from the replay)
    else tl.simMaps.push({from: ws.from, to: ws.to, puzzle: pz.id, pts: [[ws.from, st], [ws.from + 0.6, settle], [ws.to, settle]]});
    // with a follow card over the action, the answer lines clear out when the card comes in (≤ 8 words on screen)
    const wEnd = L.endCard && L.endCardOverlay ? r3(ws.to - (T.endCard ?? 0.7)) : ws.to;
    text(ws.from, wEnd, 'winner', L.answer ?? pz.winner[0], true);
    text(ws.from + 0.6, wEnd, 'winner2', L.why, true);
    tl.checks.push({t: r3(ws.from), puzzle: pz.id});
    tl.sfx.push({t: ws.from, type: 'ding'});
    const items = (L.choices ?? pz.choices).map((c: {key: string; label: string}) => ({...c, color: colors[c.key]}));
    // pills only while picking: the reveal keeps the middle of the screen for the action
    tl.choices.push({from: ps.from, to: r3(ps.to), compactAt: ws.to, puzzle: pz.id, items, answer: pz.answer, revealAt: ws.from, step: 0.12, place: 'mid'} as ChoiceCue);
    // optional 1-second end card before the loop restarts (e.g. "Follow for a new puzzle every day")
    if (L.endCard && L.endCardOverlay) {
      // follow card over the moving action (rewatch rule): the last ≤ 0.7 s of the answer, no held shot
      text(r3(ws.to - (T.endCard ?? 0.7)), ws.to, 'end', L.endCard, true);
      if (L.endCardTop !== undefined) (tl.texts[tl.texts.length - 1] as {top?: number}).top = L.endCardTop; // keep the card clear of the host's face
    } else if (L.endCard) {
      const es = seg('endcard', T.endCard ?? 1.0, pz.id, n);
      simStatic(es, pz.id, settle);
      text(es.from, es.to, 'end', L.endCard, true);
    }
    // seamless loop: the last ~0.5 s replays the moments just BEFORE frame 0 (same camera, same rate, the
    // question popping back in), so the last frame flows straight into frame 0 with no visible jump
    if (L.loopBack !== false) {
      const rate = (L.freeze - L.start) / T.build; // sim seconds per video second in the opening
      const lb = seg('loopback', T.loopBack ?? 0.5, pz.id, n);
      const s0 = Math.max(0, L.start - (lb.to - lb.from) * rate);
      // a still opening (nothing may move before the pick) loops with a fast REWIND of the real run back to the set-up
      if (L.loopBackRewind) {
        const last = tl.simMaps[tl.simMaps.length - 1].pts;
        tl.simMaps.push({from: lb.from, to: lb.to, puzzle: pz.id, pts: [[lb.from, Math.min(last[last.length - 1][1], L.rewindFrom ?? Infinity)], [lb.to, L.start]]}); // rewindFrom: where the motion really ends (skip the still tail)
        tl.sfx.push({t: lb.from, type: 'whoosh', gain: 0.7});
      } else tl.simMaps.push({from: lb.from, to: lb.to, puzzle: pz.id, pts: [[lb.from, s0], [lb.to, L.start]]});
      tl.texts.push({from: r3(lb.from + 0.04), to: r3(lb.to + 0.5), kind: 'question', text: L.question, center: true}); // runs past the end: no fade-out at the loop point
      tl.sfx.push({t: lb.to - 0.5, type: 'riser'});
    }
    // the look's trails start where the Short's motion starts
    if (ep.look) (tl as unknown as {look: unknown}).look = {trailRadius: 0.03, bloomThreshold: 1.0, ...ep.look, trailFrom: ep.look.trailFrom ?? L.start};
    if (L.pilot) (tl as unknown as {pilot: unknown}).pilot = L.pilot; // rider design + poses (from the private stories repo)
    // HOST: keys given per segment ({seg, u, pose, lever}) become video times; the last key holds to the end
    if (L.host) {
      const segs = tl.segments.filter((x) => x.puzzle === pz.id);
      // every keyed track ({seg, u, ...}) becomes video times: gestures, look targets, grips, steps
      const res = (arr: {seg: string; u: number}[] | undefined, name: string) => {
        if (!arr) return undefined;
        const out = arr.map(({seg: sk, u, ...rest}) => {
          const sg = segs.find((x) => x.kind === sk);
          if (!sg) throw new Error(`host ${name}: no '${sk}' segment`);
          return {t: r3(sg.from + (sg.to - sg.from) * u), ...rest};
        });
        for (let j = 1; j < out.length; j++) if (out[j].t < out[j - 1].t) throw new Error(`host ${name} out of order`);
        return out;
      };
      (tl as unknown as {host: unknown}).host = {...L.host, keys: res(L.host.keys, 'keys'), look: res(L.host.look, 'look'), grip: res(L.host.grip, 'grip'), steps: res(L.host.steps, 'steps'), base: res(L.host.base, 'base')};
    }
    return;
  }
  // SHORTS open on motion: the question is on screen from frame 0 over the set-up starting to move
  // (cut well before any outcome), then a quick rewind to the start for the choices
  const short = ep.format === 'short';
  const hookEnd: number = short ? sims[pz.id].shortHook ?? 0 : 0;
  let hs: Segment | null = null;
  if (short) {
    hs = seg('hook', T.shortHook ?? 1.8, pz.id, n);
    tl.simMaps.push({from: hs.from, to: hs.to, puzzle: pz.id, pts: [[hs.from, 0], [hs.to, hookEnd]]});
    tl.sfx.push({t: hs.from + 0.05, type: 'whoosh'});
  }
  // QUESTION (one or two lines)
  const qs = seg('question', T.question + (pz.question.length > 1 ? T.question2 : 0) + T.setup, pz.id, n);
  // questionSim [a, b]: the set-up builds itself during the question (e.g. blocks stacked one by
  // one), stopping at b — before anything that decides the answer happens
  const q0: number = pz.questionSim?.[1] ?? 0;
  if (short && pz.questionSim) simStatic(qs, pz.id, q0); // the hook already built it
  else if (short) tl.simMaps.push({from: qs.from, to: qs.to, puzzle: pz.id, pts: [[qs.from, hookEnd], [qs.from + 0.35, 0], [qs.to, 0]]}); // rewind
  else if (pz.questionSim) tl.simMaps.push({from: qs.from, to: qs.to, puzzle: pz.id, pts: [[qs.from, pz.questionSim[0]], [qs.from + 0.3, pz.questionSim[0]], [qs.to - 0.3, q0], [qs.to, q0]]});
  else simStatic(qs, pz.id, 0);
  const q1 = hs ? hs.from : qs.from + 0.35; // first question line (Shorts: frame 0, full strength)
  if (pz.tag) text(hs ? hs.from : qs.from + 0.1, qs.to, 'tag', pz.tag, short);
  if (pz.question.length === 1) text(q1, qs.to - 0.05, 'question', pz.question[0], short);
  else {
    text(q1, qs.from + T.question2 + 0.2, 'question', pz.question[0], short);
    text(qs.from + T.question2 + 0.2, qs.to - 0.05, 'question', pz.question[1]);
    tl.sfx.push({t: qs.from + T.question2 + 0.2, type: 'whoosh', gain: 0.7});
  }
  tl.sfx.push({t: qs.from + 0.3, type: 'whoosh'});
  // CHOICES
  const cs = seg('choices', T.choices, pz.id, n);
  simStatic(cs, pz.id, q0);
  // pills pop in one after another; in a tight Short all of them are up for at least ~1 s
  const cstep = Math.min(0.55, (T.choices - 1.35) / Math.max(1, pz.choices.length - 1));
  pz.choices.forEach((_: unknown, k: number) => tl.sfx.push({t: cs.from + 0.35 + k * cstep, type: 'pop'}));
  // PAUSE + 3-2-1
  const ps = seg('pause', T.pause, pz.id, n);
  simStatic(ps, pz.id, q0);
  text(ps.from + 0.1, ps.to - 0.1, 'pause', 'PAUSE AND PICK!');
  tl.sfx.push({t: ps.from + 0.1, type: 'pop', gain: 0.8});
  [3, 2, 1].forEach((k, j) => {
    // 3-2-1 spread over the pause (1 s apart normally; faster in tight Shorts)
    const step = Math.min(1, (T.pause - 0.75) / 3);
    tl.countdown.push({t: r3(ps.from + 0.7 + j * step), n: k});
    tl.sfx.push({t: ps.from + 0.7 + j * step, type: 'tick'});
  });
  // REVEAL (slow-mo, warp segments)
  const pts: [number, number][] = [];
  let st = q0;
  let vt = t;
  pts.push([r3(vt), q0]);
  for (const w of pz.reveal) {
    vt += (w.to - st) / w.speed;
    st = w.to;
    pts.push([r3(vt), st]);
  }
  const rs = seg('reveal', vt - t + 0.6, pz.id, n);
  pts.push([rs.to, st + 0.6 * (pz.reveal[pz.reveal.length - 1].speed)]);
  tl.simMaps.push({from: rs.from, to: rs.to, puzzle: pz.id, pts});
  tl.sfx.push({t: rs.from, type: 'start'});
  const slowEnd = pz.reveal[0].speed < 1 ? (pz.reveal.length > 1 ? pts[1][0] : rs.to) : rs.from;
  if (slowEnd > rs.from) text(rs.from + 0.2, slowEnd, 'slowmo', 'SLOW MOTION');
  // REPLAY from a second angle
  const rp = pz.replay;
  const rpDur = (rp.to - rp.from) / rp.speed;
  const rps = seg('replay', rpDur, pz.id, n);
  tl.simMaps.push({from: rps.from, to: rps.to, puzzle: pz.id, pts: [[rps.from, rp.from], [rps.to, rp.to]]});
  text(rps.from + 0.1, rps.to - 0.1, 'replay', 'REPLAY');
  tl.sfx.push({t: rps.from, type: 'rewind'});
  if (pz.realtime) {
    // the whole thing once more at real speed (how fast it really is)
    const rt = seg('realtime', pz.realtime + 0.5, pz.id, n);
    tl.simMaps.push({from: rt.from, to: rt.to, puzzle: pz.id, pts: [[rt.from, 0], [rt.from + 0.25, 0], [rt.to - 0.25, pz.realtime], [rt.to, pz.realtime]]});
    text(rt.from + 0.1, rt.to - 0.1, 'replay', 'REAL SPEED');
  }
  // WINNER
  const ws = seg('winner', T.winner, pz.id, n);
  const settle = Math.min(endState(pz.id), Math.max(st, lastFinish(pz.id)) + 0.4);
  tl.simMaps.push({from: ws.from, to: ws.to, puzzle: pz.id, pts: [[ws.from, Math.min(st, settle)], [ws.from + 0.8, settle], [ws.to, settle]]});
  // the answer pops in at full strength (no fade) and holds for the whole winner segment
  text(ws.from + 0.15, ws.to, 'winner', pz.winner[0], true);
  text(ws.from + 0.5, ws.to, 'winner2', pz.winner[1], true);
  tl.checks.push({t: r3(ws.from + 0.15), puzzle: pz.id});
  tl.sfx.push({t: ws.from + 0.15, type: 'ding'});
  // WHY
  const whyLines: {text: string; kind: 'why' | 'why-real'}[] = [...pz.why.map((l: string) => ({text: l, kind: 'why' as const})), ...(pz.realWorld ? [{text: pz.realWorld, kind: 'why-real' as const}] : [])];
  const ys = seg('why', whyLines.length * T.whyLine + 0.2, pz.id, n);
  simStatic(ys, pz.id, settle);
  // card, heading and first line appear together: never an empty card
  text(ys.from, ys.to, 'whyHead', 'WHY?', true);
  whyLines.forEach((line, k) => {
    const a = ys.from + k * T.whyLine;
    text(a, k === whyLines.length - 1 ? ys.to : a + T.whyLine, line.kind, line.text, true);
    tl.sfx.push({t: a, type: 'pop', gain: 0.6});
  });
  tl.diagrams.push({from: ys.from, to: ys.to, puzzle: pz.id, type: pz.diagram});
  tl.sfx.push({t: ys.from, type: 'whoosh', gain: 0.6});
  // SCORE
  const ss = seg('score', T.score, pz.id, n);
  simStatic(ss, pz.id, settle);
  score += 1;
  text(ss.from + 0.15, ss.to - 0.05, 'score', '+1 IF YOU GOT IT');
  tl.coins.push({t: r3(ss.from + 0.25), score});
  tl.sfx.push({t: ss.from + 0.25, type: 'coin'});
  // choices stay on screen from the choice segment until the winner card goes
  // full cards while choosing; letter badges only from the pause until the winner card
  tl.choices.push({from: cs.from, to: ws.from, compactAt: ps.from, puzzle: pz.id, items: pz.choices.map((c: {key: string; label: string}) => ({...c, color: colors[c.key]})), answer: pz.answer, revealAt: ws.from, step: r3(cstep)} as ChoiceCue);
  if (ep.format !== 'short') tl.chips.push({from: r3(cs.from), to: r3(t), text: `${n}/${ep.puzzles.length}`});
  void chipStart;
  if (ep.halfway && n === ep.halfway.after) {
    const boss = ep.puzzles[ep.puzzles.length - 1].id;
    const hs = seg('halfway', 3.4, boss, 0);
    simStatic(hs, boss, 0);
    text(hs.from + 0.15, hs.to - 0.1, 'halfway', ep.halfway.text);
    tl.sfx.push({t: hs.from + 0.1, type: 'whoosh'});
  }
});

// ---------------------------------------------------------------- end card
if (ep.layout === 'loop') {
  // no end card: the last frame is the answer, then the Short loops to its in-motion first frame
} else if (ep.end.score) {
  const boss = ep.puzzles[ep.puzzles.length - 1].id;
  const parts: {text: string; kind: TextCue['kind']; dur: number}[] = [
    ...ep.end.score.map((l: string) => ({text: l, kind: 'scorecard' as const, dur: 2.2})),
    {text: ep.end.comment, kind: 'comment' as const, dur: 2.4},
    {text: ep.end.tease, kind: 'tease' as const, dur: 3.2},
  ];
  const es = seg('end', parts.reduce((a, p) => a + p.dur, 0) + 0.6, boss, 0);
  simStatic(es, boss, endState(boss));
  let a = es.from + 0.2;
  parts.forEach((p, k) => {
    text(a, k === parts.length - 1 ? es.to - 0.1 : a + p.dur, p.kind, p.text);
    tl.sfx.push({t: a, type: p.kind === 'tease' ? 'whoosh' : p.kind === 'comment' ? 'coin' : 'pop'});
    a += p.dur;
  });
} else {
  const lines: string[] = ep.end.lines;
  // Shorts end on a cliffhanger: the NEXT puzzle's set-up (teaser), never its answer
  const endPz = ep.teaser ? ep.teaser.id : ep.puzzles[ep.puzzles.length - 1].id;
  const es = seg('end', lines.length * T.endLine + 0.8, endPz, 0);
  simStatic(es, endPz, ep.teaser ? ep.teaser.questionSim?.[1] ?? 0 : endState(endPz)); // a build-up teaser shows its built set-up
  if (ep.teaser) tl.teaser = ep.teaser.id;
  lines.forEach((l, k) => {
    const a = es.from + 0.2 + k * T.endLine;
    text(a, k === lines.length - 1 ? es.to - 0.1 : a + T.endLine - 0.05, k === lines.length - 1 ? 'next' : 'end', l);
    tl.sfx.push({t: a, type: k === lines.length - 1 ? 'whoosh' : 'pop'});
  });
}
tl.duration = r3(t);

// ---------------------------------------------------------------- 8-word check (every frame)
const choiceWords = (c: ChoiceCue, vt: number) =>
  c.items.reduce((s, it, k) => s + (vt >= c.compactAt ? 1 : vt >= c.from + 0.35 + k * (c.step ?? 0.55) ? countWords(c.place === 'mid' ? it.label : `${it.key} ${it.label}`) : 0), 0); // loop Shorts: the A/B/C circle is a badge, not a word
let worst = {vt: 0, words: 0, what: ''};
for (let f = 0; f < tl.duration * tl.fps; f++) {
  const vt = f / tl.fps;
  const txt = tl.texts.filter((x) => vt >= x.from && vt < x.to);
  const ch = tl.choices.filter((x) => vt >= x.from && vt < x.to);
  const chips = tl.chips.filter((x) => vt >= x.from && vt < x.to);
  const cd = tl.countdown.filter((x) => vt >= x.t && vt < x.t + 0.95);
  const dg = tl.diagrams.filter((x) => vt >= x.from && vt < x.to);
  // choices are hidden while WHY/score show; the tag hides once choices appear
  const words =
    txt.filter((x) => x.kind !== 'premise').reduce((s, x) => s + countWords(x.text), 0) + /* premise captions: own cap (≤ 5 words), checked below */ ch.reduce((s, c) => s + choiceWords(c, vt), 0) + chips.length + cd.length + dg.reduce((s, d) => s + ((sims[d.puzzle] as unknown as {diagram?: {words?: number}}).diagram?.words ?? DIAGRAM_WORDS[d.type] ?? 0), 0);
  if (words > worst.words) worst = {vt, words, what: [...txt.map((x) => x.text), ...ch.map((c) => c.items.map((i) => `${i.key} ${i.label}`).join(' | ')), ...chips.map((c) => c.text)].join(' / ')};
}
// every puzzle must end with "+1 IF YOU GOT IT"
for (const p of tl.puzzles) {
  const sc = tl.segments.find((s) => s.kind === 'score' && s.puzzle === p.id);
  if (ep.layout !== 'loop' && (!sc || !tl.texts.some((x) => x.kind === 'score' && x.from >= sc.from && x.from < sc.to))) throw new Error(`puzzle ${p.id} has no +1 score card`);
}
tl.maxWords = worst.words;
for (const x of tl.texts.filter((y) => y.kind === 'premise'))
  if (countWords(x.text) > 5) {
    console.error(`FAIL: premise caption over 5 words: "${x.text}"`);
    process.exit(2);
  }
fs.mkdirSync(path.dirname(outPath), {recursive: true});
fs.writeFileSync(outPath, JSON.stringify(tl, null, 1));
console.log(`timeline: ${tl.duration.toFixed(2)}s, ${tl.segments.length} segments, ${tl.texts.length} text cues`);
// public CI logs must not show episode text
console.log(`max words on screen: ${worst.words} at ${worst.vt.toFixed(2)}s${process.env.GITHUB_ACTIONS ? '' : ` (${worst.what})`}`);
if (worst.words > 8) {
  console.error('FAIL: more than 8 words on screen at once');
  process.exit(2);
}
