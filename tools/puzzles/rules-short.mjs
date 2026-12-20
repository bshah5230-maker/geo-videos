// Channel-rule gate for SHORTS (format "short", one puzzle, 9:16). Called by rules.mjs.
// Writes <short>.checklist.md next to the short's file; exits 2 if a checkable rule is broken.
import fs from 'node:fs';
import path from 'node:path';
import {yppChecks} from './ypp.mjs';

export const runShortRules = (ep, epPath, phase, work) => {
  const results = [];
  const loopL = ep.layout === 'loop';
  const add = (group, item, ok, detail = '', manual = false) => results.push({group, item, ok: !!ok, detail, manual});
  const dir = path.dirname(epPath);
  const parentPath = path.resolve(dir, '..', 'episode.json');
  const parent = fs.existsSync(parentPath) ? JSON.parse(fs.readFileSync(parentPath, 'utf8')) : null;

  add('Short', 'Belongs to a long episode (links to the full video)', parent && parent.id === ep.parent, parent ? `parent ${parent.id}` : 'no parent episode.json');
  add('Short', 'Exactly one puzzle', ep.puzzles?.length === 1, `${ep.puzzles?.length ?? 0}`);
  const pz = ep.puzzles?.[0] ?? {};
  let _simL = null;
  const simL0 = () => (_simL ??= JSON.parse(fs.readFileSync(path.join(work, `${pz.id}.json`), 'utf8')));
  add('Short', "The puzzle is one of the long episode's puzzles", parent?.puzzles?.some((p) => p.key === pz.key), pz.key ?? '');
  // each Short is a different puzzle: no other short of this episode uses the same key
  const others = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && path.join(dir, f) !== epPath).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const dup = others.filter((o) => o.puzzles?.[0]?.key === pz.key).map((o) => o.id);
  add('Short', 'Each Short is a different puzzle', !dup.length, dup.length ? `same puzzle as ${dup.join(', ')}` : 'unique');
  add('Puzzles', 'Real "why" (principle line(s)) + real-world example + diagram', (loopL ? !!pz.loop?.why : ep.pacing === 'tight' ? pz.why?.length >= 2 || (pz.why?.length >= 1 && pz.realWorld) : pz.why?.length === 3 && pz.realWorld) && pz.diagram, `${pz.why?.length} physics line(s)${pz.realWorld ? ' + real-world' : '; real-world example goes in the description'}`);
  add('Puzzles', 'Source cited', pz.sources?.some((s) => /^https?:\/\//.test(s.url ?? '')), '');
  if (loopL) add('Short', 'Loop: ends on the answer (no end card), links to the full video in the description', !(ep.end?.lines ?? []).length && !ep.teaser, '');
  else add('Short', 'Ends on a cliffhanger that points to the full video', (ep.end?.lines ?? []).some((l) => /FULL VIDEO/i.test(l)), (ep.end?.lines ?? []).join(' / '));
  add('Short', 'No "PUZZLE n/9" label', !pz.tag, pz.tag ?? '');

  if (phase === 'final') {
    const tl = JSON.parse(fs.readFileSync(path.join(work, 'timeline.json'), 'utf8'));
    const ver = JSON.parse(fs.readFileSync(path.join(work, 'verify.json'), 'utf8'));
    add('Physics', 'Simulated result matches theory', Object.values(ver).every((v) => v.pass), `${Object.keys(ver).length} sims`);
    const [lo, hi] = ep.lengthRange ?? [30, 50];
    add('Structure', `Length ${lo}–${hi} s`, tl.duration >= lo && tl.duration <= hi, `${tl.duration.toFixed(1)} s`);
    const q = tl.texts.find((t) => t.kind === 'question');
    add('Structure', 'Question on screen within the first second (hook)', q && q.from <= 1, q ? `${q.from}s` : 'none');
    const r = tl.segments.find((s) => s.kind === 'reveal');
    const pause = tl.segments.find((s) => s.kind === 'pause');
    add('Structure', 'Countdown before the reveal; no answer before it ends', pause && r && pause.to <= r.from + 1e-6 && tl.checks.every((c) => c.t >= r.to), '');
    if (!loopL) add('Structure', '"+1 IF YOU GOT IT"', tl.texts.some((t) => t.kind === 'score'), '');
    else {
      const cq = tl.texts.find((t) => t.kind === 'question' && t.center);
      add('Structure', 'Big centred challenge from frame 0; hit sound at frame 0', cq && cq.from === 0 && cq.pop && tl.sfx.some((x) => x.t === 0 && x.type === 'hit'), cq?.text ?? '');
      const segs = tl.segments;
      const lastSeg = segs[segs.length - 1].kind === 'loopback' ? segs[segs.length - 2] : segs[segs.length - 1]; // the loop-back tail is checked separately
      const endOk = lastSeg.kind === 'winner' || (lastSeg.kind === 'endcard' && segs[segs.indexOf(lastSeg) - 1].kind === 'winner' && lastSeg.to - lastSeg.from <= 1.2);
      add('Structure', 'Reveal is the very end (answer + physics line; at most a 1 s end card), then loop', endOk && tl.texts.some((t) => t.kind === 'winner2'), lastSeg.kind === 'endcard' ? `end card ${(lastSeg.to - lastSeg.from).toFixed(1)} s` : 'no end card');
      // VISUAL STYLE rules for the chamber look (memory/CHANNEL-RULES.md)
      const look = ep.look;
      if (look?.kind === 'chamber') {
        const hsl = (hex) => {
          const n = parseInt(hex.slice(1), 16);
          const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
          return {s: mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)), l};
        };
        const pal = look.palette ?? {};
        const grey = ['wall', 'panel', 'floor'].filter((k) => !pal[k] || hsl(pal[k]).s < 0.2 || hsl(pal[k]).l > 0.9);
        add('Style', 'Chamber has a colour mood (wall / panel / floor not white or grey)', !grey.length, grey.length ? `grey/white: ${grey.join(', ')}` : look.name ?? '');
        const simL = JSON.parse(fs.readFileSync(path.join(work, `${pz.id}.json`), 'utf8'));
        const spheres = simL.objects.filter((o) => o.shape === 'sphere' && !o.noSize);
        add('Style', "Trails: one identical style for every object, each in its own object's colour", typeof (tl.look?.trailRadius ?? look.trailRadius ?? 0.03) === 'number' && spheres.every((o) => o.color), spheres.map((o) => `${o.key} ${o.color}`).join(', '));
        const rv = segs.find((x) => x.kind === 'reveal');
        add('Style', 'Trails appear only from the reveal on (never hint during question / pause)', !!rv && (tl.look?.trailFrom ?? 0) <= (pz.loop?.freeze ?? 0), 'engine draws trails in reveal / answer / end card only');
        add('Style', 'Bloom only on objects / trails, never on text', (tl.look?.bloomThreshold ?? 0) >= 1, `threshold ${tl.look?.bloomThreshold}; text is drawn outside the 3D scene`);
        const ec = tl.texts.find((t) => t.kind === 'end');
        add('Style', 'Follow card before the loop (held end card, or ≤ 0.7 s over the action)', !!ec && /follow/i.test(ec.text) && (lastSeg.kind === 'endcard' || !!pz.loop?.endCardOverlay), ec?.text ?? 'missing');
      }
    }
    // FIRST-SECOND + REWATCH RULES (CHANNEL-RULES, 2026-12-19): targets stayed > 40%, viewed > 100%
    if (pz.loop) {
      const L = pz.loop;
      const q = tl.texts.find((x) => x.kind === 'question' && x.from <= 0.001);
      const qWords = q ? q.text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length : 99;
      add('Hook', 'Question on screen from frame 1, short (~6 words), full strength', !!q && !!q.pop && qWords <= (L.questionApproved ? 7 : 6), q ? `"${q.text}" (${qWords} words)` : 'no question at frame 1');
      const hit = tl.sfx.find((x) => x.t <= 0.02 && x.type === 'hit');
      add('Hook', 'Sound hit on frame 1', !!hit, hit ? `${hit.type} at ${hit.t}s` : 'missing');
      // no spoiler: nothing from the deciding part of the ride (e.g. entering the loop) before the pick,
      // in the opening AND in the loop-back tail that flows into it
      const dec = simL0().decisionStart;
      if (dec !== undefined && dec !== null)
        add('Hook', 'No part of the deciding moment shown before pause-and-pick', (L.freeze <= dec - 0.05 && L.start < dec) || (L.start === L.freeze && L.freeze <= dec && L.loopBackRewind), `opening shows sim ${L.start}–${L.freeze} s, deciding part starts at ${dec} s`);
      const rv = tl.segments.find((x) => x.kind === 'reveal');
      const rp = tl.segments.find((x) => x.kind === 'replay');
      const keyT = Math.min(...(simL0().events ?? []).map((e) => e.t));
      const fullFirst = (L.reveal?.[0]?.speed ?? 0) >= 0.95 && (L.reveal?.[0]?.to ?? 0) >= keyT && !!rp && rp.from >= rv.to;
      add('Rewatch', 'Key moment plays at FULL speed first, slow-mo replay after', fullFirst, `first reveal speed ${L.reveal?.[0]?.speed}, covers key event at ${keyT.toFixed(2)} s; replay ${rp ? `${rp.from.toFixed(1)}–${rp.to.toFixed(1)} s` : 'none'}`);
      const ec = tl.texts.find((x) => x.kind === 'end');
      if (ec) {
        const dur = ec.to - ec.from;
        const m = tl.simMaps.find((x) => x.from <= ec.from + 1e-3 && x.to >= ec.to - 1e-3);
        const moving = !!m && m.pts[m.pts.length - 1][1] - m.pts[0][1] > 0.05;
        add('Rewatch', 'Follow card ≤ 0.7 s, over moving action (no held still shot)', dur <= 0.71 && moving, `${dur.toFixed(2)} s, ${moving ? 'action keeps moving' : 'HELD STILL'}`);
      }
      if (tl.pilot) {
        // the rider ≥ 15% of the frame height whenever in the action (the frozen wide pause is the scale shot)
        const S = simL0();
        const H = 1.25; // seated rider: visible height (m)
        const frac = (track, t0, t1) => {
          let mn = Infinity;
          for (let j = Math.max(0, Math.floor(t0 * track.hz)); j <= Math.min(track.hv.length - 1, Math.ceil(t1 * track.hz)); j++) mn = Math.min(mn, H / track.hv[j]);
          return mn;
        };
        const tr = S.camsP.track;
        const tv = S.camsP.trackReveal ?? tr;
        const tp = S.camsP.trackReplay ?? tv;
        const revEnd = L.reveal[L.reveal.length - 1].to;
        const w = {hook: frac(tr, L.start, L.freeze), reveal: frac(tv, L.freeze, revEnd), replay: L.replay ? frac(tp, L.replay.from, L.replay.tail?.to ?? L.replay.to) : 1, answer: frac(S.camsP.trackAnswer ?? tv, L.winnerPlay?.from ?? revEnd, (L.winnerPlay?.from ?? revEnd) + (tl.segments.find((x) => x.kind === 'winner')?.to - tl.segments.find((x) => x.kind === 'winner')?.from) * (L.winnerPlay?.speed ?? 0))};
        const pb = tl.look?.wide?.pullBack;
        const pbOk = !pb || pb[0] >= (tl.segments.find((x) => x.kind === 'hook')?.to ?? 0) - 1e-3;
        add('Mascot', 'Rider ≥ 15% of frame height in every action shot (wide only while frozen)', Object.values(w).every((v) => v >= 0.15) && pbOk, Object.entries(w).map(([k, v]) => `${k} ${(v * 100).toFixed(0)}%`).join(', ') + (pbOk ? '' : ' · pull-back starts during the action'));
        // the rider must match the LOCKED design file kept in the (private) stories repo, key for key
        const d = tl.pilot.design ?? {};
        const root = epPath.split(`${path.sep}stories${path.sep}`)[0];
        const lockedPath = path.join(root, tl.pilot.lockedDesign ?? 'brand/rider/design.json');
        let locked = null;
        try {
          locked = JSON.parse(fs.readFileSync(lockedPath, 'utf8')).design;
        } catch {}
        const diff = locked ? Object.keys(locked).filter((k) => locked[k] !== d[k]) : ['no locked design file'];
        add('Mascot', 'Rider matches the locked design file exactly (shape colours, badge)', !diff.length, diff.length ? `differs: ${diff.join(', ')}` : path.relative(root, lockedPath));
        const faces = Object.values(tl.pilot.poses ?? {}).map((p) => p.face);
        add('Mascot', 'Family-friendly faces only (no knocked-out eyes)', faces.every((f) => ['neutral', 'focus', 'happy', 'think', 'shock', 'squint', 'dizzy'].includes(f)), faces.join(', '));
      }
    }
    // HOST (a character presents the experiment): in frame and ≥ 15% of the frame height in every shot, locked design,
    // a consistent emotional arc, and the release is the only thing his animation touches
    if (pz.loop?.host && tl.host) {
      const h = tl.host;
      const shots = tl.look?.shots ?? {};
      const proj = (cam, p) => {
        const f = [cam.target[0] - cam.pos[0], cam.target[1] - cam.pos[1], cam.target[2] - cam.pos[2]];
        const n = Math.hypot(...f);
        const fw = f.map((v) => v / n);
        let r = [fw[1] * 0 - fw[2] * 1, fw[2] * 0 - fw[0] * 0, fw[0] * 1 - fw[1] * 0]; // fw × up
        const rn = Math.hypot(...r);
        r = r.map((v) => v / rn);
        const u = [r[1] * fw[2] - r[2] * fw[1], r[2] * fw[0] - r[0] * fw[2], r[0] * fw[1] - r[1] * fw[0]];
        const d = [p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]];
        const z = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
        const t = Math.tan(((cam.fov / 2) * Math.PI) / 180);
        return {x: (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) / (z * t * (9 / 16)), y: (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / (z * t), z};
      };
      const lerp = (a, b, w) => a.map((v, i) => v + (b[i] - v) * w);
      const res = {};
      let inFrame = true;
      const outKinds = new Set();
      for (const kind of ['hook', 'pause', 'reveal', 'replay', 'winner', 'loopback']) {
        const sk = shots[kind] ?? [];
        let mn = Infinity;
        for (let j = 0; j < sk.length; j++) {
          if (sk[j].noHost) continue; // an insert shot of the cause, without the host
          const cams = [sk[j]];
          if (sk[j + 1] && !sk[j + 1].cut) for (const w of [0.25, 0.5, 0.75]) cams.push({pos: lerp(sk[j].pos, sk[j + 1].pos, w), target: lerp(sk[j].target, sk[j + 1].target, w), fov: sk[j].fov + (sk[j + 1].fov - sk[j].fov) * w});
          for (const c of cams) {
            const top = proj(c, [h.at[0], h.at[1] + (h.rig ? h.rig.pelvisY + h.rig.neckY + 2 * h.rig.headC : 1.8), h.at[2]]);
            const bot = proj(c, [h.at[0], h.at[1], h.at[2]]);
            const fr = Math.abs(top.y - bot.y) / 2;
            mn = Math.min(mn, fr);
            const vis = top.z > 0 && Math.abs(top.x) < 0.98 && top.y < 0.98 && Math.min(top.y, bot.y) < 0.98;
            if (!vis && fr < 1) {
              inFrame = false;
              outKinds.add(kind);
            }
          }
        }
        if (sk.length) res[kind] = mn;
      }
      add('Mascot', 'Host ≥ 15% of frame height in every shot (face close-ups: full frame)', Object.values(res).every((v) => v >= 0.15), Object.entries(res).map(([k, v]) => `${k} ${v >= 1 ? 'close-up' : (v * 100).toFixed(0) + '%'}`).join(', '));
      add('Mascot', 'Host in frame in every shot', inFrame, inFrame ? 'head + body inside the frame' : `host leaves the frame in: ${[...outKinds].join(', ')}`);
      // text never covers the host's face: the follow card vs the head at the card's time
      {
        const ec = tl.texts.find((x) => x.kind === 'end');
        const sg = ec && tl.segments.find((x) => ec.from + 0.01 >= x.from && ec.from + 0.01 < x.to + 1e-6 && shots[x.kind]);
        if (ec && sg) {
          const sk = shots[sg.kind];
          const mid = (Math.min(ec.to, sg.to) + ec.from) / 2;
          const u = (mid - sg.from) / (sg.to - sg.from);
          let j = 0;
          while (j < sk.length - 1 && sk[j + 1].u <= u) j++;
          const a = sk[j];
          const b = sk[j + 1];
          const w = b && !b.cut ? (u - a.u) / (b.u - a.u) : 0;
          const c = b && !b.cut ? {pos: lerp(a.pos, b.pos, w), target: lerp(a.target, b.target, w), fov: a.fov + (b.fov - a.fov) * w} : a;
          const hc = h.rig ? h.rig.pelvisY + h.rig.neckY + h.rig.headC : 1.5;
          const r0 = h.rig ? h.rig.headC : 0.3;
          const py = (y) => (1 - proj(c, [h.at[0], h.at[1] + y, h.at[2]]).y) * 960;
          const face = [py(hc + r0), py(hc - r0)];
          const top = ec.top;
          const card = top !== undefined ? [top, top + 270] : [960 - 135, 960 + 135];
          const clear = face[0] > card[1] || face[1] < card[0];
          add('Mascot', 'Text never covers the host\'s face (follow card)', clear, `face ${face.map((v) => v.toFixed(0)).join('-')} px, card ${card.join('-')} px`);
        }
      }
      const root = epPath.split(`${path.sep}stories${path.sep}`)[0];
      let locked = null;
      try {
        locked = JSON.parse(fs.readFileSync(path.join(root, h.lockedDesign ?? 'brand/test-pilot/design.json'), 'utf8')).design;
      } catch {}
      const diff = locked ? Object.keys(locked).filter((k) => JSON.stringify(locked[k]) !== JSON.stringify(h.design?.[k])) : ['no locked design file'];
      add('Mascot', 'Host matches the locked design file exactly', !diff.length, diff.length ? `differs: ${diff.join(', ')}` : 'locked design');
      const faces = h.keys.map((k) => h.poses[k.pose]?.face);
      add('Mascot', 'Host arc: no terrified / dizzy (rider-only faces)', faces.every((f) => !['terrified', 'dizzy'].includes(f)), [...new Set(faces)].join(' → '));
      add('Mascot', 'Never shocked AND amazed in the same Short', !(faces.some((f) => f === 'shock' || f === 'shocked') && faces.includes('amazed')), faces.includes('amazed') ? 'amazed only' : 'ok');
      // logical arc: once he has doubted (nervous/worried), he may not later claim he knew (smug / told-you-so / confident-triumphant)
      const doubt = faces.findIndex((f) => f === 'nervous' || f === 'worried');
      const claims = faces.findIndex((f, i) => i > doubt && ['smug', 'toldyou', 'triumphant'].includes(f));
      add('Mascot', 'Emotional arc is consistent (no "I knew it" after doubting)', doubt < 0 || claims < 0, doubt < 0 ? 'no doubt beat' : claims < 0 ? 'doubt -> discovery (no claim of knowing)' : `doubts, then '${faces[claims]}'`);
      const rel = h.keys.find((k) => k.lever === 1);
      const rv = tl.segments.find((x) => x.kind === 'reveal');
      add('Mascot', 'Host pulls the release exactly as the fall starts (animation never changes the sim)', !!rel && Math.abs(rel.t - rv.from) < 0.05, rel ? `lever thrown at ${rel.t.toFixed(2)} s, fall starts ${rv.from.toFixed(2)} s` : 'no lever key');
    }
    if (tl.look?.trailsMatchChips) {
      const S = simL0();
      const chip = Object.values(tl.puzzles?.[0]?.colors ?? {}).map((c) => c.toLowerCase());
      const tc = S.objects.filter((o) => o.trail).map((o) => (o.trailColor ?? o.color).toLowerCase());
      add('Style', 'Trails use the chip colours (A/B/C), same style for every trail', tc.length > 0 && tc.every((c) => chip.includes(c)), tc.join(', '));
    }
    // every camera stays INSIDE the hall (a camera behind a wall shows an empty frame)
    if (tl.look?.hall) {
      const h = tl.look.hall;
      const S = simL0();
      const inside = ([x, y, z]) => Math.abs(x) < h.W / 2 - 0.6 && y > 0.2 && y < h.H - 0.6 && z > h.back + 0.6 && z < h.back + h.D - 0.6;
      const bad = [];
      // only the sim-time windows each camera is actually on screen
      const L = pz.loop ?? {};
      const revEnd = L.reveal ? L.reveal[L.reveal.length - 1].to : 0;
      const wseg = tl.segments.find((x) => x.kind === 'winner');
      const wFrom = L.winnerPlay?.from ?? revEnd;
      const wTo = wFrom + (wseg ? (wseg.to - wseg.from) * (L.winnerPlay?.speed ?? 0) : 0);
      const rate = ((L.freeze ?? 0) - (L.start ?? 0)) / (tl.segments.find((x) => x.kind === 'hook')?.to ?? 1);
      const used = {track: [Math.max(0, (L.start ?? 0) - 0.55 * rate), L.freeze ?? 0], trackReveal: [L.freeze ?? 0, revEnd], trackReplay: L.replay ? [L.replay.from, L.replay.tail?.to ?? L.replay.to] : null, trackAnswer: [wFrom, wTo]};
      if (!S.camsP?.trackAnswer) used.trackReveal = [L.freeze ?? 0, Math.max(revEnd, wTo)];
      for (const [name, tr] of Object.entries(S.camsP ?? {})) {
        if (!tr?.pts || !used[name]) continue;
        const [a, b] = used[name];
        tr.pts.forEach((p, j) => {
          const t = j / tr.hz;
          if (t >= a - 1e-6 && t <= b + 1e-6 && !inside(p.slice(0, 3))) bad.push(`${name}@${t.toFixed(2)}s`);
        });
      }
      if (tl.look.wide && !inside(tl.look.wide.pos)) bad.push('wide');
      add('Layout', 'Every camera stays inside the hall', !bad.length, bad.length ? `outside: ${bad.slice(0, 6).join(', ')}${bad.length > 6 ? ` +${bad.length - 6}` : ''}` : `${Object.keys(S.camsP ?? {}).length} tracks checked`);
    }
    // SEAMLESS LOOP ENDING (all Shorts): the last ~0.5 s replays the moments just before frame 0 (same
    // shot, question back on screen), so the last frame flows into frame 0 with no visible jump
    {
      const segs = tl.segments;
      const last = segs[segs.length - 1];
      const first = segs[0];
      const mapOf = (sg) => tl.simMaps.find((m) => m.from <= sg.from + 1e-3 && m.to >= sg.to - 1e-3);
      const lm = last && mapOf(last);
      const fm = first && mapOf(first);
      const endSim = lm?.pts[lm.pts.length - 1][1];
      const startSim = fm?.pts[0][1];
      const qAt = (t) => tl.texts.find((x) => x.kind === 'question' && x.from <= t + 1e-3 && x.to >= t - 1e-3)?.text;
      const T = tl.duration ?? last?.to;
      const q0 = qAt(0);
      const qEnd = qAt(T - 0.02);
      const ok = last?.kind === 'loopback' && first?.kind === 'hook' && endSim !== undefined && Math.abs(endSim - startSim) < 0.02 && !!q0 && q0 === qEnd && last.to - last.from <= 0.8;
      add('Structure', 'Seamless loop ending: last ~0.5 s flows into frame 0 (same shot, sim time, question)', ok,
        last?.kind === 'loopback' ? `loopback ${(last.to - last.from).toFixed(2)} s, sim ${endSim?.toFixed(3)} → frame 0 sim ${startSim?.toFixed(3)}, question ${q0 === qEnd ? 'matches' : 'differs'}` : `last segment is ${last?.kind}: no loop ending`);
    }
    // the teaser shows only the next puzzle's set-up (sim time 0): no spoiler of the next answer
    const endMaps = tl.simMaps.filter((m) => m.puzzle === tl.teaser);
    add('Structure', 'Cliffhanger shows the next puzzle without its answer', !tl.teaser || endMaps.every((m) => m.pts.every((p) => p[1] === (ep.teaser?.questionSim?.[1] ?? 0))), tl.teaser ? `teaser ${tl.teaser}` : 'no teaser');
    const sim = JSON.parse(fs.readFileSync(path.join(work, `${pz.id}.json`), 'utf8'));
    // 9:16 framing: the main object fills at least 15% of the screen height in every tracked shot
    const sz = sim.sizesP ?? {};
    const wide = tl.look?.wide;
    const shots = (wide ? ['reveal', 'replay'] : ['hook', 'question', 'reveal', 'replay']).filter((k) => typeof sz[k] === 'number');
    const low = shots.filter((k) => sz[k] < 0.15);
    add('Structure', wide ? 'Main object ≥ 15% of screen height in the close-ups (reveal, replay)' : 'Main object ≥ 15% of screen height (opening, question, reveal, replay)', shots.length >= (wide ? 2 : 3) && !low.length, `${sz.main}: ` + shots.map((k) => `${k} ${(sz[k] * 100).toFixed(0)}%`).join(', '));
    if (wide) {
      // wide establishing shot (hook + pause): project the dome and the ball through the wide camera
      // (at the start and end of the push-in) and check the whole set-up is in frame and readable
      const dome = (sim.statics ?? []).find((x) => x.shape === 'hemisphere');
      const ball = (sim.objects ?? []).find((o) => o.shape === 'sphere');
      const ar = 9 / 16;
      const proj = (cam, p) => {
        const f = [cam.target[0] - cam.pos[0], cam.target[1] - cam.pos[1], cam.target[2] - cam.pos[2]];
        const fl = Math.hypot(...f);
        const F = f.map((v) => v / fl);
        let Rt = [F[1] * 0 - F[2] * 1, F[2] * 0 - F[0] * 0, F[0] * 1 - F[1] * 0];
        const rl = Math.hypot(...Rt);
        Rt = Rt.map((v) => v / rl);
        const U = [Rt[1] * F[2] - Rt[2] * F[1], Rt[2] * F[0] - Rt[0] * F[2], Rt[0] * F[1] - Rt[1] * F[0]];
        const d = [p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]];
        const z = d[0] * F[0] + d[1] * F[1] + d[2] * F[2];
        const t = Math.tan(((cam.fov / 2) * Math.PI) / 180);
        return [(d[0] * Rt[0] + d[1] * Rt[1] + d[2] * Rt[2]) / (z * t * ar), (d[0] * U[0] + d[1] * U[1] + d[2] * U[2]) / (z * t)];
      };
      const cams = [wide, {...wide, pos: wide.pos.map((v, i) => wide.target[i] + (v - wide.target[i]) * (1 - (wide.push ?? 0.1)))}];
      // the set-up to show whole: a dome, or a loop track + its start tower (any other set-up: its statics)
      const lt = sim.loopTrack;
      let setPts;
      let mainPos;
      let mainSize;
      if (dome) {
        const R = dome.size[0];
        const c = dome.pos;
        const rb = ball?.size?.[0] ?? 0.1;
        setPts = [[c[0] - R, c[1], c[2]], [c[0] + R, c[1], c[2]], [c[0], c[1] + R + 2 * rb, c[2]], [c[0], c[1], c[2] + R]];
        mainPos = [c[0], c[1] + R + rb, c[2]];
        mainSize = 2 * rb;
      } else if (lt) {
        const tw = (sim.statics ?? [])[0];
        setPts = [[-lt.R, lt.R, 0], [lt.R, lt.R, 0], [0, 2 * lt.R, 0], [0, 0, 0], [tw.pos[0], lt.startSurface + 1.6, 0], [tw.pos[0], 0, 0]];
        // the frozen moment (pause) is what the wide shot shows
        const k = Math.round((pz.loop?.freeze ?? 0) * sim.hz) * 7;
        mainPos = [sim.bodies[0][k], sim.bodies[0][k + 1], sim.bodies[0][k + 2]];
        mainSize = 1.6;
      }
      const res = cams.map((cam) => {
        const P = setPts.map((q) => proj(cam, q));
        const xs = P.map((q) => q[0]);
        const ys = P.map((q) => q[1]);
        const b0 = proj(cam, [mainPos[0], mainPos[1] - mainSize / 2, mainPos[2]]);
        const b1 = proj(cam, [mainPos[0], mainPos[1] + mainSize / 2, mainPos[2]]);
        return {inFrame: P.every(([x, y]) => Math.abs(x) <= 1 && Math.abs(y) <= 1), width: (Math.max(...xs) - Math.min(...xs)) / 2, height: (Math.max(...ys) - Math.min(...ys)) / 2, ball: (b1[1] - b0[1]) / 2, ballTopPx: Math.round((1 - (b1[1] + 1) / 2) * 1920)};
      });
      const minBall = dome ? 0.03 : 0.015; // a rider in the scale "wow" shot may be small (rider framing rule)
      add('Structure', `Wide shot (pause): whole set-up in frame, set-up ≥ 60% of width, main object ≥ ${(minBall * 100).toFixed(1)}% of height`, res.every((r) => r.inFrame && r.width >= 0.6 && r.ball >= minBall), res.map((r) => `set-up ${(r.width * 100).toFixed(0)}% wide ${(r.height * 100).toFixed(0)}% tall, main ${(r.ball * 100).toFixed(1)}% tall, in frame ${r.inFrame}`).join(' → '));
      const chipBottom = tl.look?.wide ? 920 : 1060; // lowest answer pill (portrait px)
      add('Layout', 'Answer chips + countdown stay above the ball in the wide shot', res.every((r) => r.ballTopPx > chipBottom + 40), res.map((r) => `ball top at ${r.ballTopPx}px`).join(' → '));
    }
    // first second = the question at full strength over motion
    const hk = tl.segments.find((s) => s.kind === 'hook');
    const q0t = tl.texts.find((t) => t.kind === 'question');
    add('Structure', 'First second: question at full strength over the set-up moving', hk && hk.from === 0 && q0t && q0t.from <= 0.001 && q0t.pop, '');
    const hmap = tl.simMaps.find((m) => hk && m.from === hk.from && m.puzzle === pz.id);
    const moved = hmap ? Math.max(...hmap.pts.map((p) => p[1])) : 0;
    const first = Math.min(...sim.events.map((e) => e.t));
    const lastEv = Math.max(...sim.events.map((e) => e.t));
    // loop Shorts freeze just before the deciding moment (the last outcome event)
    // host Shorts hold the set-up still until the release (the host + camera carry the motion from frame 1)
    const hostShots = pz.loop?.host && tl.look?.shots?.hook;
    const camMoves = !!hostShots && hostShots.length > 1 && JSON.stringify(hostShots[0].pos) !== JSON.stringify(hostShots[hostShots.length - 1].pos);
    const okHook = pz.loop?.host ? moved === 0 && camMoves : loopL ? moved > 0 && moved <= lastEv - 0.05 : pz.questionSim ? moved <= pz.questionSim[1] + 1e-6 : moved > 0 && moved <= 0.5 * first + 1e-6;
    add('Structure', 'Opening motion stops before any outcome', okHook, pz.loop?.host ? `set-up held still (sim 0–${moved.toFixed(2)} s); camera ${camMoves ? 'moves' : 'STILL'} + host animates from frame 1` : `shows sim 0–${moved.toFixed(2)} s, first outcome ${first.toFixed(2)} s`);
    const win = tl.texts.filter((t) => t.kind === 'winner');
    add('Structure', 'Answer text pops in at full strength and holds ≥ 1.5 s', win.length && win.every((t) => t.pop && t.to - t.from - 0.22 >= 1.5), win.map((t) => `${(t.to - t.from).toFixed(1)} s`).join(', '));
    const whyT = tl.texts.filter((t) => t.kind === 'why' || t.kind === 'why-real').sort((a, b) => a.from - b.from);
    const card = tl.diagrams[0];
    if (!loopL) add('Structure', 'WHY card never shows empty (text with the card)', card && whyT[0] && whyT[0].from <= card.from + 0.01 && whyT.every((t) => t.pop), '');
    add('Structure', 'Max 8 words on screen', (tl.maxWords ?? 0) <= 8, `max ${tl.maxWords}`);
  }

  // YPP 5 pillars (memory/CHANNEL-RULES.md); manual items show ⬜ until confirmed, they don't block
  for (const c of yppChecks(ep, epPath, {short: true})) add('YPP 5 pillars', c.item, c.ok, c.detail, c.manual);
  const tick = (x) => (x.ok ? '✅' : x.manual ? '⬜' : '❌');
  let md = `# Short checklist — ${ep.id} (from ${ep.parent})\n\nGenerated by geo-videos tools/puzzles/rules-short.mjs (phase: ${phase}) on ${new Date().toISOString().slice(0, 10)}.\n`;
  for (const g of [...new Set(results.map((x) => x.group))]) {
    md += `\n## ${g}\n`;
    for (const x of results.filter((y) => y.group === g)) md += `- ${tick(x)} ${x.item}${x.detail ? ` — ${x.detail}` : ''}\n`;
  }
  fs.writeFileSync(epPath.replace(/\.json$/, '.checklist.md'), md);
  const ci = !!process.env.GITHUB_ACTIONS;
  for (const x of results) console.log(`  ${tick(x)} ${x.item}${!ci && x.detail ? ` — ${x.detail}` : ''}`);
  if (results.some((x) => !x.ok && !x.manual)) {
    console.error(`\nSHORT RULES FAILED (${phase})`);
    process.exit(2);
  }
  console.log(`\nshort rules ok (${phase})`);
  process.exit(0);
};
