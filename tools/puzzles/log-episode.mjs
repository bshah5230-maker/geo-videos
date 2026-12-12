// After a render: write the episode into the memory files (idempotent — re-running replaces its rows).
//   node tools/puzzles/log-episode.mjs <episode.json> --status "30fps preview rendered"
// - memory/used-puzzles.md: one row per puzzle (key, also-blocks, principle, setup, answer, episode)
// - memory/episode-log.md: one row with theme, set, palette, camera, hook, intro, reveal, music,
//   title, thumbnail, status
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const epPath = args.find((a) => a.endsWith('.json'));
const opt = (n, d) => (args.indexOf(`--${n}`) >= 0 ? args[args.indexOf(`--${n}`) + 1] : d);
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const mem = path.resolve(path.dirname(epPath), '..', '..', 'memory');
const date = opt('date', new Date().toISOString().slice(0, 10));
const status = opt('status', 'rendered');
const id = String(ep.id).toUpperCase();
const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ');

const upsertRows = (file, headerStart, rows, isOwn) => {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const h = lines.findIndex((l) => l.startsWith(headerStart));
  if (h < 0) throw new Error(`table "${headerStart}" not found in ${file}`);
  let end = h + 2;
  while (end < lines.length && lines[end].startsWith('|')) end++;
  const kept = lines.slice(h + 2, end).filter((l) => !isOwn(l.split('|').slice(1, -1).map((c) => c.trim())));
  const out = [...lines.slice(0, h + 2), ...kept, ...rows, ...lines.slice(end)];
  fs.writeFileSync(file, out.join('\n'));
};

// used puzzles: # Key Also Principle Setup Answer Episode
const usedFile = path.join(mem, 'used-puzzles.md');
const usedTxt = fs.readFileSync(usedFile, 'utf8');
const existing = (usedTxt.match(/^\| (\d+) \|/gm) ?? []).length;
const ownEp = (c) => c.toUpperCase().startsWith(id);
const keptCount = (usedTxt.split('\n').filter((l) => /^\| \d+ \|/.test(l) && !ownEp(l.split('|')[7]?.trim() ?? '')).length) || existing;
const usedRows = ep.puzzles.map((p, i) => `| ${keptCount + i + 1} | ${p.key} | ${cell((p.alsoBlocks ?? []).join(', '))} | ${cell(p.principle ?? p.why?.join(' / '))} | ${cell(p.question.join(' '))} | ${cell(p.winner.join(' '))} | ${id} (${date}) |`);
upsertRows(usedFile, '| # | Key |', usedRows, (c) => ownEp(c[6] ?? ''));

// episode log
const st = ep.style ?? {};
const logRow = `| ${id} | ${date} | ${cell(ep.theme)} | ${cell(st.set)} | ${cell(st.palette)} | ${cell(st.camera)} | ${cell(st.hook)} | ${cell(st.intro)} | ${cell(st.reveal)} | ${cell(st.music)} | ${cell(ep.title)} | ${cell(ep.thumbnail)} | ${cell(status)} |`;
upsertRows(path.join(mem, 'episode-log.md'), '| Ep |', [logRow], (c) => ownEp(c[0] ?? ''));
console.log(`logged ${id}: ${usedRows.length} puzzles → used-puzzles.md, 1 row → episode-log.md (${status})`);
