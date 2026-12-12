// One command for a puzzle episode ("Predict the Physics" format):
// simulate (Rapier) + theory check → timeline (8-word check) → music + librosa beats → render →
// SFX mix → FFmpeg mux → ffprobe checks.
//
//   npm run puzzles -- <episode.json> [--fps 30] [--out out/name.mp4] [--skip-render]
//
// The episode file lives in video-stories; its data is staged to public/puzzles/<id>/ (ignored
// by git). Set REMOTION_BROWSER to use a local Chrome. Fails if any check fails.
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
  console.error('usage: npm run puzzles -- <episode.json> [--fps 30] [--out out/file.mp4]');
  process.exit(1);
}
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const fps = Number(opt('fps', ep.fps ?? 30));
const out = opt('out', `out/${ep.id}_${fps}fps.mp4`);
const work = path.join('out', 'puzzles', ep.id);
const stage = path.join('public', 'puzzles', ep.id);
fs.mkdirSync(work, {recursive: true});
fs.mkdirSync(stage, {recursive: true});
const run = (cmd, a) => {
  console.log(`\n> ${cmd} ${a.join(' ')}`);
  execFileSync(cmd, a, {stdio: 'inherit'});
};
const t0 = Date.now();

// 1. Simulate + verify against theory (exits non-zero on disagreement)
run('node', ['tools/puzzles/simulate.mjs', epPath, work]);
// 2. Timeline (+ 8-word check)
run('npx', ['tsx', 'tools/puzzles/timeline.ts', epPath, work, path.join(work, 'timeline.json')]);
const tl = JSON.parse(fs.readFileSync(path.join(work, 'timeline.json'), 'utf8'));
const D = tl.duration;
// 3. Music (our own procedural track) + beats (librosa)
const music = path.join(work, 'music.wav');
const sections = tl.segments.filter((s) => ['question', 'reveal', 'why', 'end'].includes(s.kind)).map((s) => s.from.toFixed(2)).join(',');
run('python3', ['tools/tournaments/music.py', music, '--seconds', String(D + 1), '--bpm', String(ep.music?.bpm ?? 112), '--seed', String(ep.music?.seed ?? 31), '--sections', sections]);
run('python3', ['tools/tournaments/beats.py', music, path.join(work, 'beats.json')]);
// 4. Stage for Remotion
for (const f of ['timeline.json', 'beats.json', ...tl.puzzles.map((p) => `${p.id}.json`)]) fs.copyFileSync(path.join(work, f), path.join(stage, f));
// 5. Render (silent) — one tab: two tabs sharing software WebGL corrupt frames
const silent = path.join(work, `video_${fps}fps.mp4`);
if (!args.includes('--skip-render')) {
  const props = JSON.stringify({data: ep.id, fps, durationSec: D, fx: true});
  const r = ['remotion', 'render', 'src/index.ts', 'PredictPhysics', silent, `--props=${props}`, '--codec=h264', '--crf=16', '--muted', '--log=error',
    `--concurrency=${process.env.CONCURRENCY ?? 1}`, '--timeout=120000', '--gl=swangle'];
  if (process.env.REMOTION_BROWSER) r.push(`--browser-executable=${process.env.REMOTION_BROWSER}`);
  run('npx', r);
}
// 6. SFX + music mix, then mux (Remotion h264 is full-range → standard yuv420p)
const mix = path.join(work, 'mix.wav');
run('python3', ['tools/puzzles/audio.py', path.join(work, 'timeline.json'), work, mix, '--music', music]);
fs.mkdirSync(path.dirname(out), {recursive: true});
run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', mix, '-map', '0:v', '-map', '1:a', '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out]);

// 7. Verify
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
const verify = JSON.parse(fs.readFileSync(path.join(work, 'verify.json'), 'utf8'));
const checks = [
  ['physics matches theory', Object.values(verify).every((x) => x.pass), Object.entries(verify).map(([k, x]) => `${k}:${x.pass ? 'ok' : 'FAIL'}`).join(' ')],
  ['video codec h264', v.codec_name === 'h264', v.codec_name],
  ['pixel format yuv420p', v.pix_fmt === 'yuv420p', v.pix_fmt],
  ['1920x1080', v.width === 1920 && v.height === 1080, `${v.width}x${v.height}`],
  [`${fps} fps`, Math.abs(num / den - fps) < 0.01, v.r_frame_rate],
  ['audio stream (aac)', !!a && a.codec_name === 'aac', a ? `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch` : 'none'],
  [`duration ≈ ${D.toFixed(2)}s`, Math.abs(Number(info.format.duration) - D) < 0.15, Number(info.format.duration).toFixed(3)],
  ['no corrupted frames', spikes.length === 0, spikes.length ? `${spikes.length} suspect: ${spikes.slice(0, 12).join(', ')}` : `0 of ${yavg.length} frames flagged`],
  ['audio not silent', !/max_volume: -inf/.test(det) && /max_volume/.test(det), det.replace(/\n/g, ' | ')],
];
console.log('\nchecks:');
let ok = true;
for (const [name, pass, val] of checks) {
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(24)} ${val}`);
  ok = ok && pass;
}
console.log(`\n${ok ? 'READY' : 'NOT READY'}: ${out}  (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
process.exit(ok ? 0 : 2);
