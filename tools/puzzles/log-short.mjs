// Log a Short's style in memory/shorts-log.md (YPP pillar 2: no identical hook/camera/reveal combo
// within the last 5 Shorts). Upserts the row for this Short.
//
//   node tools/puzzles/log-short.mjs <short.json> --status "posted 2026-12-17"
import fs from 'node:fs';
import path from 'node:path';
import {shortStyle} from './ypp.mjs';

const file = process.argv[2];
const si = process.argv.indexOf('--status');
const status = si > 0 ? process.argv[si + 1] : 'rendered';
const ep = JSON.parse(fs.readFileSync(file, 'utf8'));
const log = path.resolve(path.dirname(file), '..', '..', '..', 'memory', 'shorts-log.md');
const st = shortStyle(ep);
const row = `| ${ep.id} | ${ep.puzzles[0].key} | ${st.hook} | ${st.camera} | ${st.reveal} | ${status} |`;
let s = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
const re = new RegExp(`^\\| ${ep.id} \\|.*$`, 'm');
s = re.test(s) ? s.replace(re, row) : s.trimEnd() + '\n' + row + '\n';
fs.writeFileSync(log, s);
console.log(row);
