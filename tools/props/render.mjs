// Parallel render of a composition from a manifest of props files (generic).
// Manifest: {id, composition, fps, segments: [{props, from, to}], audio?: "file.flac"}; paths are relative to the manifest.
// Each segment is frames [from, to) of one props file; the video is the segments in order.
//   node tools/props/render.mjs <manifest> --stage plan --chunks N
//   node tools/props/render.mjs <manifest> --stage chunk --chunk K
//   node tools/props/render.mjs <manifest> --stage finalize --out file.mp4
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [man, ...rest] = process.argv.slice(2);
const arg = (k, d) => {
  const i = rest.indexOf(`--${k}`);
  return i >= 0 ? rest[i + 1] : d;
};
const M = JSON.parse(fs.readFileSync(man, 'utf8'));
if (!/^[A-Za-z0-9_-]+$/.test(M.id)) throw new Error('bad id');
if (!/^[A-Za-z0-9_-]+$/.test(M.composition)) throw new Error('bad composition');
const dir = path.dirname(man);
const work = path.join('out', 'props', M.id);
fs.mkdirSync(path.join(work, 'chunks'), {recursive: true});
const safe = (f) => {
  if (!/^[A-Za-z0-9._-]+$/.test(f)) throw new Error(`bad file name ${f}`);
  return path.join(dir, f);
};
const run = (cmd, a) => execFileSync(cmd, a, {stdio: 'inherit'});

const stage = arg('stage');
if (stage === 'plan') {
  const n = Math.max(1, Math.min(20, Number(arg('chunks', '8'))));
  const total = M.segments.reduce((s, g) => s + (g.to - g.from), 0);
  const per = Math.ceil(total / n);
  const chunks = [];
  let cur = [];
  let left = per;
  for (const g of M.segments) {
    safe(g.props);
    let a = g.from;
    while (a < g.to) {
      const take = Math.min(g.to - a, left);
      cur.push({props: g.props, from: a, to: a + take});
      a += take;
      left -= take;
      if (left === 0) {
        chunks.push(cur);
        cur = [];
        left = per;
      }
    }
  }
  if (cur.length) chunks.push(cur);
  const plan = {fps: M.fps, total, durationSec: total / M.fps, chunks: chunks.map((pieces, chunk) => ({chunk, pieces}))};
  fs.writeFileSync(path.join(work, 'plan.json'), JSON.stringify(plan, null, 1));
  console.log(`frames ${total}, ${chunks.length} chunks`);
} else if (stage === 'chunk') {
  const k = Number(arg('chunk'));
  const plan = JSON.parse(fs.readFileSync(path.join(work, 'plan.json'), 'utf8'));
  const c = plan.chunks.find((x) => x.chunk === k);
  const parts = [];
  c.pieces.forEach((p, i) => {
    const f = path.join(work, 'chunks', `c${String(k).padStart(3, '0')}_${String(i).padStart(3, '0')}.mp4`);
    run('npx', ['remotion', 'render', 'src/index.ts', M.composition, f, `--props=${safe(p.props)}`, `--frames=${p.from}-${p.to - 1}`, '--codec=h264', '--crf=16', '--muted', '--log=error',
      `--concurrency=${process.env.CONCURRENCY ?? 2}`, '--timeout=180000', '--gl=swangle', ...(process.env.BROWSER ? [`--browser-executable=${process.env.BROWSER}`] : [])]);
    parts.push(f);
  });
  fs.writeFileSync(path.join(work, 'chunks', `c${String(k).padStart(3, '0')}.txt`), parts.map((f) => path.basename(f)).join('\n'));
} else if (stage === 'finalize') {
  const out = arg('out', path.join('out', `${M.id}.mp4`));
  const plan = JSON.parse(fs.readFileSync(path.join(work, 'plan.json'), 'utf8'));
  const list = [];
  for (const c of plan.chunks) {
    const t = fs.readFileSync(path.join(work, 'chunks', `c${String(c.chunk).padStart(3, '0')}.txt`), 'utf8').trim().split('\n');
    for (const f of t) list.push(`file '${path.resolve(work, 'chunks', f)}'`);
  }
  fs.writeFileSync(path.join(work, 'list.txt'), list.join('\n'));
  const video = path.join(work, 'video.mp4');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'list.txt'), '-c', 'copy', video]);
  const measure = () => {
    const loud = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${out}" -vn -af ebur128=peak=true -f null - 2>&1 | sed -n '/Summary/,$p'`]).toString();
    return [Number((loud.match(/Peak:\s+(-?[\d.]+)/) ?? [])[1]), Number((loud.match(/I:\s+(-?[\d.]+)/) ?? [])[1])];
  };
  let tp = NaN;
  let lufs = NaN;
  if (M.audio) {
    // true-peak limiting: oversample 4x around the limiter (the AAC encoder adds overshoot); lower the ceiling if needed
    for (const lim of [0.6, 0.5, 0.42]) {
      run('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-i', safe(M.audio), '-filter_complex', `[1:a]loudnorm=I=-14:TP=-2:LRA=11,aresample=192000,alimiter=limit=${lim}:level=false,aresample=48000[a]`,
        '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', '-shortest', out]);
      [tp, lufs] = measure();
      if (tp <= -1.2) break;
    }
  } else {
    fs.copyFileSync(video, out);
    [tp, lufs] = measure();
  }
  // checks: length, frame rate, loudness, true peak
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=r_frame_rate,width,height,nb_frames', '-of', 'json', out]).toString());
  const checks = {durationSec: Number(probe.format.duration), expectedSec: plan.durationSec, video: probe.streams.find((s) => s.width), truePeakDbfs: tp, integratedLufs: lufs, pass: !(tp > -1) && Math.abs(Number(probe.format.duration) - plan.durationSec) < 0.2};
  fs.writeFileSync(path.join(work, 'checks.json'), JSON.stringify(checks, null, 1));
  console.log(JSON.stringify(checks));
  if (!checks.pass) process.exit(1);
} else throw new Error('stage?');
