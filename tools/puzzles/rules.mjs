// Channel-rule gate for puzzle episodes. Runs twice in every build:
//   node tools/puzzles/rules.mjs <episode.json> --phase plan            (before simulating)
//   node tools/puzzles/rules.mjs <episode.json> --phase final --work <dir>  (after the timeline)
// Reads the memory files next to the episode (video-stories/memory/), writes the filled checklist
// to <episode dir>/checklist.md and EXITS 2 if any checkable rule is broken.
// Rules live in video-stories/memory/CHANNEL-RULES.md.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const epPath = args.find((a) => a.endsWith('.json'));
const opt = (n, d) => (args.indexOf(`--${n}`) >= 0 ? args[args.indexOf(`--${n}`) + 1] : d);
const phase = opt('phase', 'plan');
const work = opt('work', null);
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
if (ep.format === 'short') {
  const {runShortRules} = await import('./rules-short.mjs');
  runShortRules(ep, path.resolve(epPath), phase, work);
}
const epDir = path.dirname(epPath);
const mem = path.resolve(epDir, '..', '..', 'memory');
const results = []; // {group, item, ok, detail, manual}
const add = (group, item, ok, detail = '', manual = false) => results.push({group, item, ok: !!ok, detail, manual});
const read = (f) => (fs.existsSync(path.join(mem, f)) ? fs.readFileSync(path.join(mem, f), 'utf8') : null);
const isLong = (ep.format ?? 'long') === 'long';
const id = String(ep.id).toLowerCase();

// ---------- memory files
const files = ['CHANNEL-RULES.md', 'used-puzzles.md', 'episode-log.md', 'idea-bank.md'];
const missing = files.filter((f) => read(f) === null);
add('Memory', 'Memory files present (rules, used puzzles, episode log, idea bank)', !missing.length, missing.length ? `missing: ${missing.join(', ')}` : 'all 4 found');

// markdown table rows → arrays of trimmed cells
const rows = (md, headerStart) => {
  if (!md) return [];
  const lines = md.split('\n');
  const h = lines.findIndex((l) => l.startsWith(headerStart));
  if (h < 0) return [];
  const out = [];
  for (let i = h + 2; i < lines.length && lines[i].startsWith('|'); i++) out.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
  return out;
};
const ownRow = (cell) => cell.toLowerCase().startsWith(id);

// ---------- puzzles vs used-puzzles
const used = rows(read('used-puzzles.md'), '| # | Key |'); // # Key Also Principle Setup Answer Episode
const blocked = new Map();
for (const r of used) {
  if (ownRow(r[6] ?? '')) continue;
  const keys = [r[1], ...(r[2] ?? '').split(',')].map((k) => k.trim().toLowerCase()).filter(Boolean);
  for (const k of keys) blocked.set(k, `${r[1]} (${r[6]})`);
}
const pz = ep.puzzles ?? [];
if (isLong) add('Puzzles', '8–10 puzzles', pz.length >= 8 && pz.length <= 10, `${pz.length} puzzles`);
const keys = pz.map((p) => (p.key ?? '').toLowerCase());
add('Puzzles', 'Every puzzle has a principle key', keys.every(Boolean), keys.filter((k) => !k).length ? 'missing key' : keys.join(', '));
const dupIn = keys.filter((k, i) => k && keys.indexOf(k) !== i);
add('Puzzles', 'No principle repeats inside the episode', !dupIn.length, dupIn.join(', ') || 'unique');
const reused = keys.filter((k) => blocked.has(k)).map((k) => `${k} → ${blocked.get(k)}`);
add('Puzzles', 'No puzzle used before or blocked as a near-duplicate', !reused.length, reused.join('; ') || `checked against ${used.length} logged puzzles`);
const noWhy = pz.filter((p) => !(Array.isArray(p.why) && p.why.length >= 3 && p.why.every((l) => l && l.trim()))).map((p) => p.id);
add('Puzzles', 'Every puzzle has 3 "why" lines', !noWhy.length, noWhy.join(', ') || 'ok');
const noReal = pz.filter((p) => !(p.realWorld && p.realWorld.trim())).map((p) => p.id);
add('Puzzles', 'Every puzzle has a real-world example', !noReal.length, noReal.join(', ') || 'ok');
const noDia = pz.filter((p) => !p.diagram).map((p) => p.id);
add('Puzzles', 'Every puzzle has an animated diagram', !noDia.length, noDia.join(', ') || 'ok');
const noSrc = pz.filter((p) => !(Array.isArray(p.sources) && p.sources.some((s) => /^https?:\/\//.test(s.url ?? '')))).map((p) => p.id);
add('Puzzles', 'Every puzzle cites a source with a link', !noSrc.length, noSrc.join(', ') || `${pz.reduce((n, p) => n + (p.sources?.length ?? 0), 0)} sources`);
if (isLong) {
  const boss = pz[pz.length - 1];
  add('Puzzles', 'Last puzzle is the final boss', /boss/i.test(boss?.level ?? '') || /boss/i.test(boss?.tag ?? ''), boss?.level ?? '');
  // surprise in every window of 3 puzzles
  const gaps = [];
  for (let i = 0; i + 3 <= pz.length; i++) if (!pz.slice(i, i + 3).some((p) => p.surprise)) gaps.push(`#${i + 1}–#${i + 3}`);
  add('Puzzles', 'A surprise in every run of 3 puzzles', !gaps.length, gaps.join(', ') || pz.map((p, i) => (p.surprise ? `#${i + 1}` : '')).filter(Boolean).join(' '));
  add('Puzzles', 'Hook is built from the final puzzle', ep.hook?.puzzle === boss?.id, `hook uses ${ep.hook?.puzzle}`);
}

// ---------- style vs episode log
const log = rows(read('episode-log.md'), '| Ep |').filter((r) => !ownRow(r[0])); // newest last
const code = (s) => (String(s ?? '').match(/^[A-Z]\d+/) ?? [String(s ?? '').trim().toLowerCase()])[0];
const st = ep.style ?? {};
const need = ['set', 'palette', 'camera', 'hook', 'intro', 'reveal', 'music'];
const miss = need.filter((k) => !st[k]);
add('Variety', 'Style fully specified (set, palette, camera, hook, intro, reveal, music)', !miss.length, miss.join(', ') || 'ok');
const last = (n) => log.slice(-n);
// columns: Ep Date Theme Set Palette Camera Hook Intro Reveal Music Title Thumb Status
const norm = (s) => String(s ?? '').trim().toLowerCase();
const themeHit = last(10).filter((r) => ep.theme && norm(r[2]) === norm(ep.theme));
add('Variety', 'Theme not used in the last 10 episodes', ep.theme && !themeHit.length, ep.theme ? (themeHit.map((r) => r[0]).join(', ') || ep.theme) : 'no theme');
const prev = log[log.length - 1];
add('Variety', 'Studio set and palette differ from the previous episode', !prev || (norm(prev[3]) !== norm(st.set) && norm(prev[4]) !== norm(st.palette)), prev ? `previous: ${prev[0]}` : 'first episode');
const combo = (r) => [norm(r[3]), norm(r[4]), code(r[5]), code(r[7]), code(r[8]), code(r[9])].join('|');
const mine = [norm(st.set), norm(st.palette), code(st.camera), code(st.intro), code(st.reveal), code(st.music)].join('|');
const comboHit = last(10).filter((r) => combo(r) === mine);
add('Variety', 'Style combo not used in the last 10 episodes', !comboHit.length, comboHit.map((r) => r[0]).join(', ') || 'new combo');
const hookHit = last(5).filter((r) => code(r[6]) === code(st.hook));
add('Variety', 'Hook type not used in the last 5 episodes', !hookHit.length, hookHit.length ? `${code(st.hook)} used in ${hookHit.map((r) => r[0]).join(', ')}` : `${code(st.hook)} is new`);
const hsl = (hex) => {
  const n = parseInt(String(hex).slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  return {s: mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)), l};
};
const grey = ['top', 'horizon', 'floor'].filter((k) => !ep.studio?.[k] || hsl(ep.studio[k]).s < 0.2 || hsl(ep.studio[k]).l > 0.9);
add('Variety', 'Coloured studio (not white / grey)', !grey.length, grey.length ? `too white/grey: ${grey.join(', ')}` : `${ep.studio?.name}`);
// colour fatigue: lighting + accent must change at least every 3 puzzles (same set, new light)
{
  const acts = ep.acts ?? [];
  const idx = (id) => ep.puzzles.findIndex((p) => p.id === id);
  const starts = acts.map((a) => idx(a.from)).filter((i) => i >= 0).sort((a, b) => a - b);
  const spans = starts.map((s0, k) => (starts[k + 1] ?? ep.puzzles.length) - s0);
  const distinct = new Set(acts.map((a) => `${a.key}|${a.rim}|${a.accent}`)).size === acts.length;
  const okActs = starts[0] === 0 && spans.every((n) => n <= 3) && distinct && acts.every((a) => a.key && a.rim && a.accent && a.tint);
  add('Variety', 'Lighting / accent changes at least every 3 puzzles', okActs, acts.length ? `${acts.length} acts, spans ${spans.join('/')}` : 'no acts defined');
}
const cmp = last(5);
add('Variety', 'Comparison table vs the last 5 episodes generated', true, `${cmp.length} previous episode(s)`);

// ---------- manual confirmations
const m = ep.manual ?? {};
add('Manual', 'Comparison reviewed — not interchangeable with recent episodes', m.comparisonReviewed && m.comparisonNote, m.comparisonNote ?? '', true);
if (args.includes('--publish')) {
  add('Manual', 'Title / description / thumbnail unique and not misleading', m.titleReviewed, m.titleReviewed ? 'confirmed' : 'not confirmed yet', true);
  add('Manual', 'Assets licensed or own work; no AI voice', m.assetsReviewed, m.assetsReviewed ? 'confirmed' : 'not confirmed yet', true);
  add('Manual', 'Demonetization risks reported', m.risksReported, m.risksReported ? 'confirmed' : 'not confirmed yet', true);
  add('Manual', 'Max 2 long videos this week', m.weeklyLimitOk, m.weeklyLimitOk ? 'confirmed' : 'not confirmed yet', true);
}

// ---------- structure (after the timeline is built)
if (phase === 'final') {
  const tl = JSON.parse(fs.readFileSync(path.join(work, 'timeline.json'), 'utf8'));
  const ver = JSON.parse(fs.readFileSync(path.join(work, 'verify.json'), 'utf8'));
  const failed = Object.entries(ver).filter(([, v]) => !v.pass).map(([k]) => k);
  add('Physics', 'Every simulated result matches theory', !failed.length, failed.join(', ') || `${Object.keys(ver).length} sims checked`);
  const hookSeg = tl.segments.find((s) => s.kind === 'hook');
  const hookTxt = tl.texts.filter((t) => t.kind === 'hook');
  add('Structure', 'Hook in the first 3 s, on a dark box', hookSeg && hookSeg.from === 0 && hookTxt.length && hookTxt[0].from <= 0.5 && hookTxt.every((t) => t.from < 3), hookTxt.length ? `claim at ${hookTxt[0].from}s` : 'no hook text');
  // NO SPOILERS: the hook may show the boss being set up, never how it ends
  const simOf = (id) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(work, `${id}.json`), 'utf8'));
    } catch {
      return null;
    }
  };
  if (hookSeg) {
    const hs = simOf(hookSeg.puzzle);
    const maps = tl.simMaps.filter((m) => m.from >= hookSeg.from - 1e-6 && m.to <= hookSeg.to + 1e-6);
    const used = Math.max(0, ...maps.flatMap((m) => m.pts.map((q) => q[1])));
    const first = hs ? Math.min(...hs.events.map((e) => e.t)) : 0;
    const limit = 0.5 * first; // stop well before the first decisive moment (landing, lift-off, hit...)
    add('Structure', 'Hook never shows an answer (cuts before the outcome)', hs && hs.events.length && used <= limit + 1e-6, hs ? `hook shows sim 0–${used.toFixed(3)} s; first outcome at ${first.toFixed(3)} s (limit ${limit.toFixed(3)} s)` : 'hook sim missing');
    const words = (x) => String(x).toUpperCase().replace(/[^A-Z0-9×½⅓¼]+/g, ' ').trim();
    const hookWords = ` ${hookTxt.map((t) => words(t.text)).join(' ')} `;
    const leaks = [];
    for (const pz of ep.puzzles) {
      const right = pz.choices?.find((c) => c.key === pz.answer)?.label;
      const wrong = (pz.choices ?? []).filter((c) => c.key !== pz.answer).map((c) => words(c.label));
      // a label that is also a wrong choice (e.g. "TIE" vs "TIE") can't leak by itself
      if (right && !wrong.includes(words(right)) && hookWords.includes(` ${words(right)} `)) leaks.push(`${pz.id} answer`);
      for (const w of pz.winner ?? []) if (words(w).length > 3 && hookWords.includes(words(w))) leaks.push(`${pz.id} winner line`);
    }
    add('Structure', 'Hook text gives away no answer', !leaks.length, leaks.join(', ') || 'clean');
  }
  // a set-up that builds during the question must stop before the deciding moment
  const qsBad = ep.puzzles.filter((pz) => pz.questionSim).filter((pz) => {
    const sm = simOf(pz.id);
    const lastEv = sm ? Math.max(...sm.events.map((e) => e.t)) : 0;
    return !(pz.questionSim[1] < lastEv - 0.2);
  }).map((pz) => pz.id);
  add('Structure', 'Set-up shown during the question stops before the outcome', !qsBad.length, qsBad.join(', ') || `${ep.puzzles.filter((pz) => pz.questionSim).length} build-up(s) ok`);
  // SIZE: the moving objects must read on a phone, not just the grid wall behind them
  const small = [];
  for (const pz of ep.puzzles) {
    const sm = simOf(pz.id);
    if (!sm?.sizes) continue;
    // question shot ≥ 6% (it pushes in from there), reveal ≥ 7%; a lower floor needs a written reason
    const ex = pz.frame?.minSize;
    if (ex !== undefined && (!pz.frame?.sizeReason || ex < 0.035)) small.push(`${pz.id}: minSize ${ex} needs a reason and ≥ 0.035`);
    const need = {wide: ex ?? 0.06, reveal: ex ?? 0.07};
    for (const shot of ['wide', 'reveal']) if (sm.sizes[shot] < need[shot]) small.push(`${pz.id} ${shot} ${(sm.sizes[shot] * 100).toFixed(1)}% < ${(need[shot] * 100).toFixed(1)}%`);
  }
    add('Structure', 'Objects big on screen (≥ 6% of frame height in the question shot, ≥ 7% in the reveal)', !small.length, small.join('; ') || `${ep.puzzles.filter((pz) => pz.frame?.minSize === undefined).length} puzzles at full size` + ep.puzzles.filter((pz) => pz.frame?.minSize !== undefined).map((pz) => `; ${pz.id} allowed ${(pz.frame.minSize * 100).toFixed(1)}% (${pz.frame.sizeReason})`).join(''));
  add('Structure', '"Keep score… the last one is the hardest" promise', tl.texts.some((t) => t.kind === 'promise'), '');
  const reveals = tl.segments.filter((s) => s.kind === 'reveal');
  const cdOk = reveals.every((r) => {
    const pause = tl.segments.find((s) => s.kind === 'pause' && s.index === r.index);
    return pause && pause.to <= r.from + 1e-6 && tl.countdown.filter((c) => c.t >= pause.from && c.t < pause.to).length === 3;
  });
  const early = tl.checks.filter((c) => {
    const r = reveals.find((x) => x.puzzle === c.puzzle);
    return !r || c.t < r.to;
  });
  add('Structure', 'Countdown before every reveal; no answer before it ends', cdOk && !early.length, `${reveals.length} reveals`);
  const scored = tl.puzzles.filter((p) => tl.segments.some((s) => s.kind === 'score' && s.puzzle === p.id));
  add('Structure', '"+1 IF YOU GOT IT" after every puzzle', scored.length === tl.puzzles.length, `${scored.length}/${tl.puzzles.length}`);
  if (isLong) {
    add('Structure', 'Mid-video "final boss is coming" reminder', tl.texts.some((t) => t.kind === 'halfway'), '');
    add('Structure', 'Score reveal + comment prompt + next-episode tease', ['scorecard', 'comment', 'tease'].every((k) => tl.texts.some((t) => t.kind === k)), '');
    add('Structure', 'Length 8–10 minutes', tl.duration >= 480 && tl.duration <= 600, `${(tl.duration / 60).toFixed(2)} min`);
  }
  const longQ = ep.puzzles.flatMap((pz) => (pz.question ?? []).filter((q) => q.length > 34).map((q) => `${pz.id}: ${q.length} chars`));
  add('Structure', 'Question lines fit on one line (≤ 34 characters, never covers the objects)', !longQ.length, longQ.join(', ') || 'ok');
  add('Structure', 'Max 8 words on screen', (tl.maxWords ?? 0) <= 8, `max ${tl.maxWords}`);
}

// ---------- YPP 5 pillars (memory/CHANNEL-RULES.md)
{
  const {yppChecks} = await import('./ypp.mjs');
  // manual pillar items (thumbnail honesty) are required only when publishing, like the other manual items
  for (const c of yppChecks(ep, epPath)) if (!c.manual || args.includes('--publish')) add('YPP 5 pillars', c.item, c.ok, c.detail, c.manual);
}

// ---------- checklist file
const tick = (r) => (r.ok ? '✅' : r.manual ? '⬜' : '❌');
let md = `# Checklist — ${ep.id} "${ep.title ?? ''}"\n\nGenerated by geo-videos tools/puzzles/rules.mjs (phase: ${phase}) on ${new Date().toISOString().slice(0, 10)}.\nRules: memory/CHANNEL-RULES.md. ✅ pass · ❌ fail (build stops) · ⬜ manual item not confirmed yet\n`;
for (const g of [...new Set(results.map((r) => r.group))]) {
  md += `\n## ${g}\n`;
  for (const r of results.filter((x) => x.group === g)) md += `- ${tick(r)} ${r.item}${r.detail ? ` — ${r.detail}` : ''}\n`;
}
md += `\n## Comparison vs the last 5 episodes\n| | ${cmp.map((r) => r[0]).join(' | ')} | **${ep.id} (this)** |\n|---|${cmp.map(() => '---|').join('')}---|\n`;
const colsCmp = [['Theme', 2, ep.theme], ['Set', 3, st.set], ['Palette', 4, st.palette], ['Camera', 5, st.camera], ['Hook', 6, st.hook], ['Intro', 7, st.intro], ['Reveal', 8, st.reveal], ['Music', 9, st.music]];
for (const [name, i, val] of colsCmp) md += `| ${name} | ${cmp.map((r) => r[i]).join(' | ')} | **${val ?? ''}** |\n`;
if (m.comparisonNote) md += `\nReview note: ${m.comparisonNote}\n`;
fs.writeFileSync(path.join(epDir, 'checklist.md'), md);

const hard = results.filter((r) => !r.ok && !r.manual);
const soft = results.filter((r) => !r.ok && r.manual);
const ci = !!process.env.GITHUB_ACTIONS; // public logs: no episode text
for (const r of results) console.log(`  ${tick(r)} ${r.item}${!ci && r.detail ? ` — ${r.detail}` : ''}`);
if (hard.length || soft.length) {
  console.error(`\nRULES FAILED (${phase}): ${hard.length} broken, ${soft.length} manual item(s) unconfirmed. See ${path.join(epDir, 'checklist.md')}`);
  process.exit(2);
}
console.log(`\nrules ok (${phase}) — checklist: ${path.join(epDir, 'checklist.md')}`);
