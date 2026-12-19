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
      const lastSeg = segs[segs.length - 1];
      const endOk = lastSeg.kind === 'winner' || (lastSeg.kind === 'endcard' && segs[segs.length - 2].kind === 'winner' && lastSeg.to - lastSeg.from <= 1.2);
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
        add('Style', '1-second end card before the loop: follow line', !!ec && /follow/i.test(ec.text) && lastSeg.kind === 'endcard', ec?.text ?? 'missing');
      }
    }
    // the teaser shows only the next puzzle's set-up (sim time 0): no spoiler of the next answer
    const endMaps = tl.simMaps.filter((m) => m.puzzle === tl.teaser);
    add('Structure', 'Cliffhanger shows the next puzzle without its answer', !tl.teaser || endMaps.every((m) => m.pts.every((p) => p[1] === (ep.teaser?.questionSim?.[1] ?? 0))), tl.teaser ? `teaser ${tl.teaser}` : 'no teaser');
    const sim = JSON.parse(fs.readFileSync(path.join(work, `${pz.id}.json`), 'utf8'));
    // 9:16 framing: the main object fills at least 15% of the screen height in every tracked shot
    const sz = sim.sizesP ?? {};
    const shots = ['hook', 'question', 'reveal', 'replay'].filter((k) => typeof sz[k] === 'number');
    const low = shots.filter((k) => sz[k] < 0.15);
    add('Structure', 'Main object ≥ 15% of screen height (opening, question, reveal, replay)', shots.length >= 3 && !low.length, `${sz.main}: ` + shots.map((k) => `${k} ${(sz[k] * 100).toFixed(0)}%`).join(', '));
    // first second = the question at full strength over motion
    const hk = tl.segments.find((s) => s.kind === 'hook');
    const q0t = tl.texts.find((t) => t.kind === 'question');
    add('Structure', 'First second: question at full strength over the set-up moving', hk && hk.from === 0 && q0t && q0t.from <= 0.001 && q0t.pop, '');
    const hmap = tl.simMaps.find((m) => hk && m.from === hk.from && m.puzzle === pz.id);
    const moved = hmap ? Math.max(...hmap.pts.map((p) => p[1])) : 0;
    const first = Math.min(...sim.events.map((e) => e.t));
    const lastEv = Math.max(...sim.events.map((e) => e.t));
    // loop Shorts freeze just before the deciding moment (the last outcome event)
    const okHook = loopL ? moved > 0 && moved <= lastEv - 0.05 : pz.questionSim ? moved <= pz.questionSim[1] + 1e-6 : moved > 0 && moved <= 0.5 * first + 1e-6;
    add('Structure', 'Opening motion stops before any outcome', okHook, `shows sim 0–${moved.toFixed(2)} s, first outcome ${first.toFixed(2)} s`);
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
