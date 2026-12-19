// Build a puzzle episode ("Predict the Physics" format), whole or in stages.
//
// Local, all in one:
//   npm run puzzles -- <episode.json> [--fps 30] [--out out/name.mp4] [--skip-render]
//
// Staged (used by .github/workflows/render-puzzles.yml to render in parallel):
//   --stage prepare                     simulate + theory check → timeline (8-word check) → music + beats
//                                       → stage data; writes <work>/chunks.json (frame ranges)
//   --stage chunk --chunk N             render chunk N of chunks.json → <work>/chunks/chunk_NNN.mp4
//   --stage finalize                    join chunks → SFX + music mix → FFmpeg mux → checks
//   --chunks K                          number of chunks for prepare (default 1 locally)
//
// The episode file lives in video-stories; data is staged to public/puzzles/<id>/ (ignored by git).
// Set REMOTION_BROWSER to use a local Chrome. Exits non-zero if any check fails.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const args = process.argv.slice(2);
const epPath = args.find((a) => a.endsWith('.json'));
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
if (!epPath) {
  console.error('usage: npm run puzzles -- <episode.json> [--stage prepare|chunk|finalize] [--chunks K] [--chunk N] [--fps 30] [--out file.mp4]');
  process.exit(1);
}
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const fps = Number(opt('fps', ep.fps ?? 30));
const out = opt('out', `out/${ep.id}_${fps}fps.mp4`);
const stage = opt('stage', 'all');
const work = path.join('out', 'puzzles', ep.id);
const pub = path.join('public', 'puzzles', ep.id);
fs.mkdirSync(work, {recursive: true});
fs.mkdirSync(pub, {recursive: true});
const run = (cmd, a) => {
  console.log(`\n> ${cmd} ${a.join(' ')}`);
  execFileSync(cmd, a, {stdio: 'inherit'});
};
const t0 = Date.now();
const readTl = () => JSON.parse(fs.readFileSync(path.join(work, 'timeline.json'), 'utf8'));

function prepare(chunks) {
  const rules = ep.format !== 'test'; // the PTP01 format test predates the channel rules
  if (!rules) console.log('format "test": channel rules skipped');
  // 0. Channel rules, plan phase (memory: reused puzzles, style/hook repeats, why/source/real-world…)
  if (rules) run('node', ['tools/puzzles/rules.mjs', epPath, '--phase', 'plan']);
  // 1. Simulate + verify against theory (exits non-zero on disagreement)
  run('node', ['tools/puzzles/simulate.mjs', epPath, work]);
  // 2. Timeline (+ 8-word check, studio colours, +1 per puzzle)
  run('npx', ['tsx', 'tools/puzzles/timeline.ts', epPath, work, path.join(work, 'timeline.json')]);
  // 2b. Channel rules, final phase (structure: hook ≤3 s, countdowns, +1, halfway, ending, length)
  if (rules) run('node', ['tools/puzzles/rules.mjs', epPath, '--phase', 'final', '--work', work, ...(args.includes('--publish') ? ['--publish'] : [])]);
  const tl = readTl();
  // 3. Music (our own procedural track) + beats (librosa)
  const music = path.join(work, 'music.wav');
  const sections = tl.segments.filter((s) => ['question', 'reveal', 'why', 'end'].includes(s.kind)).map((s) => s.from.toFixed(2)).join(',');
  run('python3', ['tools/tournaments/music.py', music, '--seconds', String(tl.duration + 1), '--bpm', String(ep.music?.bpm ?? 112), '--seed', String(ep.music?.seed ?? 31), '--sections', sections]);
  run('python3', ['tools/tournaments/beats.py', music, path.join(work, 'beats.json')]);
  // 4. Stage for Remotion
  for (const f of ['timeline.json', 'beats.json', ...tl.puzzles.map((p) => `${p.id}.json`), ...(tl.teaser ? [`${tl.teaser}.json`] : [])]) fs.copyFileSync(path.join(work, f), path.join(pub, f));
  // 5. Frame ranges for parallel rendering
  const total = Math.round(tl.duration * fps);
  const per = Math.ceil(total / chunks);
  const ranges = [];
  for (let i = 0; i < chunks && i * per < total; i++) ranges.push({chunk: i, from: i * per, to: Math.min(total, (i + 1) * per) - 1});
  fs.writeFileSync(path.join(work, 'chunks.json'), JSON.stringify({fps, total, durationSec: tl.duration, ranges}, null, 1));
  console.log(`prepared ${ep.id}: ${tl.duration.toFixed(2)}s, ${total} frames, ${ranges.length} chunk(s)`);
}

function renderChunk(n) {
  const {durationSec, ranges} = JSON.parse(fs.readFileSync(path.join(work, 'chunks.json'), 'utf8'));
  const r = ranges[n];
  if (!r) throw new Error(`no chunk ${n}`);
  fs.mkdirSync(path.join(work, 'chunks'), {recursive: true});
  const file = path.join(work, 'chunks', `chunk_${String(n).padStart(3, '0')}.mp4`);
  const props = JSON.stringify({data: ep.id, fps, durationSec, fx: true, portrait: ep.format === 'short'});
  // one tab: two tabs sharing software WebGL corrupt frames
  const a = ['remotion', 'render', 'src/index.ts', 'PredictPhysics', file, `--props=${props}`, `--frames=${r.from}-${r.to}`, '--codec=h264', '--crf=16', '--muted', '--log=error',
    `--concurrency=${process.env.CONCURRENCY ?? 1}`, '--timeout=120000', '--gl=swangle'];
  if (process.env.REMOTION_BROWSER) a.push(`--browser-executable=${process.env.REMOTION_BROWSER}`);
  run('npx', a);
  const n2 = parseInt(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString(), 10);
  const want = r.to - r.from + 1;
  if (n2 !== want) throw new Error(`chunk ${n}: ${n2} frames, expected ${want}`);
  console.log(`chunk ${n}: frames ${r.from}-${r.to} OK (${n2})`);
}

function finalize() {
  const tl = readTl();
  const D = tl.duration;
  const {ranges} = JSON.parse(fs.readFileSync(path.join(work, 'chunks.json'), 'utf8'));
  const silent = path.join(work, `video_${fps}fps.mp4`);
  const files = ranges.map((r) => path.resolve(work, 'chunks', `chunk_${String(r.chunk).padStart(3, '0')}.mp4`));
  for (const f of files) if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
  if (files.length === 1) fs.copyFileSync(files[0], silent);
  else {
    const list = path.join(work, 'chunks.txt');
    fs.writeFileSync(list, files.map((f) => `file '${f}'`).join('\n') + '\n');
    run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', silent]);
  }
  // SFX + music mix, then mux (Remotion h264 is full-range → standard yuv420p)
  const mix = path.join(work, 'mix.wav');
  run('python3', ['tools/puzzles/audio.py', path.join(work, 'timeline.json'), work, mix, '--music', path.join(work, 'music.wav')]);
  fs.mkdirSync(path.dirname(out), {recursive: true});
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', mix, '-map', '0:v', '-map', '1:a', '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out]);
  // audio true peak must stay ≤ −1 dBFS AFTER encoding (AAC overshoot varies): measure, and if needed re-encode
  // the audio a little quieter (video copied untouched), up to 3 times
  for (let k = 0; k < 3; k++) {
    const tp = truePeak(out);
    if (tp <= -1.2) break;
    const gain = -(tp + 1.5);
    const tmp = out.replace(/\.mp4$/, '.tp.mp4');
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', tmp]);
    fs.renameSync(tmp, out);
  }
  verify(D);
}

function truePeak(file) {
  const txt = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${file}" -vn -af ebur128=peak=true -f null - 2>&1 | grep -A1 "True peak:" | tail -1`]).toString();
  const m = txt.match(/(-?[\d.]+|-inf)\s*dBFS/);
  return m ? (m[1] === '-inf' ? -99 : Number(m[1])) : 0;
}

function verify(D) {
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', out]).toString());
  const v = info.streams.find((s) => s.codec_type === 'video');
  const a = info.streams.find((s) => s.codec_type === 'audio');
  const [num, den] = v.r_frame_rate.split('/').map(Number);
  const det = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${out}" -af volumedetect -vn -f null - 2>&1 | grep -E "mean_volume|max_volume"`]).toString().trim().replace(/\[Parsed_volumedetect[^\]]*\]\s*/g, '');
  execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${out}" -vf "scale=160:90,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=${work}/yavg.txt" -an -f null - 2>/dev/null`]);
  const yavg = [...fs.readFileSync(path.join(work, 'yavg.txt'), 'utf8').matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  const spikes = [];
  for (let i = 1; i < yavg.length - 1; i++)
    if (Math.abs(yavg[i] - yavg[i - 1]) > 15 && Math.abs(yavg[i] - yavg[i + 1]) > 15 && (yavg[i] - yavg[i - 1]) * (yavg[i] - yavg[i + 1]) > 0) spikes.push(i);
  const ver = JSON.parse(fs.readFileSync(path.join(work, 'verify.json'), 'utf8'));
  const checks = [
    ['physics matches theory', Object.values(ver).every((x) => x.pass), Object.entries(ver).map(([k, x]) => `${k}:${x.pass ? 'ok' : 'FAIL'}`).join(' ')],
    ['video codec h264', v.codec_name === 'h264', v.codec_name],
    ['pixel format yuv420p', v.pix_fmt === 'yuv420p', v.pix_fmt],
    ...[ep.format === 'short' ? ['1080x1920 (9:16)', v.width === 1080 && v.height === 1920, `${v.width}x${v.height}`] : ['1920x1080', v.width === 1920 && v.height === 1080, `${v.width}x${v.height}`]],
    [`${fps} fps`, Math.abs(num / den - fps) < 0.01, v.r_frame_rate],
    ['audio stream (aac)', !!a && a.codec_name === 'aac', a ? `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch` : 'none'],
    [`duration ≈ ${D.toFixed(2)}s`, Math.abs(Number(info.format.duration) - D) < 0.15, Number(info.format.duration).toFixed(3)],
    ['no corrupted frames', spikes.length === 0, spikes.length ? `${spikes.length} suspect: ${spikes.slice(0, 12).join(', ')}` : `0 of ${yavg.length} frames flagged`],
    ['audio not silent', !/max_volume: -inf/.test(det) && /max_volume/.test(det), det.replace(/\n/g, ' | ')],
    ['audio true peak ≤ −1 dBFS', truePeak(out) <= -1.0, `${truePeak(out).toFixed(1)} dBFS`],
  ];
  console.log('\nchecks:');
  let ok = true;
  for (const [name, pass, val] of checks) {
    console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(24)} ${val}`);
    ok = ok && pass;
  }
  fs.writeFileSync(path.join(work, 'checks.json'), JSON.stringify({ok, checks}, null, 1));
  console.log(`\n${ok ? 'READY' : 'NOT READY'}: ${out}  (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
  if (!ok) process.exit(2);
}

if (stage === 'prepare') prepare(Number(opt('chunks', 1)));
else if (stage === 'chunk') renderChunk(Number(opt('chunk', 0)));
else if (stage === 'finalize') finalize();
else {
  prepare(1);
  if (!args.includes('--skip-render')) renderChunk(0);
  finalize();
}
