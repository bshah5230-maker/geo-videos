// One command for a sports-show episode (e.g. AGELESS OPEN): prepare → render → sound → MP4.
//
//   npm run show -- <show.json> <id> [--fps 30] [--out out/name.mp4] [--skip-render]
//
// <show.json> lives in video-stories; it is staged to public/show/<id>/show.json. Music is our
// own procedural track (music.py) unless the config has music.file. Verified with ffprobe at the
// end; the command fails if a check fails. Set REMOTION_BROWSER to use a local Chrome.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const args = process.argv.slice(2);
const [src, id] = args.filter((a) => !a.startsWith('--') && !/^\d+$/.test(a));
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
if (!src || !id) {
  console.error('usage: npm run show -- <show.json> <id> [--fps 30|60] [--out out/file.mp4]');
  process.exit(1);
}
const fps = Number(opt('fps', 30));
const out = opt('out', `out/${id}_${fps}fps.mp4`);
const work = path.join('out', 'show', id);
fs.mkdirSync(work, {recursive: true});
const run = (cmd, a) => {
  console.log(`\n> ${cmd} ${a.join(' ')}`);
  execFileSync(cmd, a, {stdio: 'inherit'});
};
const probe = (file, a) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', ...a, file]).toString());
const t0 = Date.now();

// 1. Stage config (resolves "auto" hammer positions, checks for hammer clashes)
run('npx', ['tsx', 'tools/show/prepare.ts', src, id]);
const c = JSON.parse(fs.readFileSync(path.join('public/show', id, 'show.json'), 'utf8'));
const D = c.duration;
// 2. Render (silent). One tab: two tabs sharing software WebGL corrupt frames.
const silent = path.join(work, `video_${fps}fps.mp4`);
if (!args.includes('--skip-render')) {
  const props = JSON.stringify({data: id, fps, durationSec: D, fx: true});
  const r = ['remotion', 'render', 'src/index.ts', 'Show', silent, `--props=${props}`, '--codec=h264', '--crf=16', '--muted', '--log=error',
    `--concurrency=${process.env.CONCURRENCY ?? 1}`, '--timeout=120000'];
  if (process.env.REMOTION_BROWSER) r.push(`--browser-executable=${process.env.REMOTION_BROWSER}`);
  run('npx', r);
}
// 3. Music + stadium sound (synthesized, our own work)
let music = path.join(work, 'music.wav');
if (c.music?.file) music = path.resolve(path.dirname(src), c.music.file);
else {
  const cuts = [...new Set(c.shots.map((s) => s.from).filter((t) => t > 0.5))].join(',');
  run('python3', ['tools/tournaments/music.py', music, '--seconds', String(D + 1), '--bpm', String(c.music?.bpm ?? 128), '--seed', String(c.music?.seed ?? 42), '--sections', cuts]);
}
const mix = path.join(work, 'mix.wav');
run('python3', ['tools/show/audio.py', path.join('public/show', id, 'show.json'), mix, '--music', music]);
// 4. Mux; Remotion's h264 is full-range (yuvj420p) → convert to standard yuv420p.
fs.mkdirSync(path.dirname(out), {recursive: true});
run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', mix, '-map', '0:v', '-map', '1:a',
  '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out]);

// 5. Verify
const info = probe(out, ['-show_streams', '-show_format']);
const v = info.streams.find((s) => s.codec_type === 'video');
const a = info.streams.find((s) => s.codec_type === 'audio');
const [num, den] = v.r_frame_rate.split('/').map(Number);
const det = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${out}" -af volumedetect -vn -f null - 2>&1 | grep -E "mean_volume|max_volume"`])
  .toString().trim().replace(/\[Parsed_volumedetect[^\]]*\]\s*/g, '');
execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${out}" -vf "scale=160:90,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=${work}/yavg.txt" -an -f null - 2>/dev/null`]);
const yavg = [...fs.readFileSync(path.join(work, 'yavg.txt'), 'utf8').matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
const spikes = [];
for (let i = 1; i < yavg.length - 1; i++) {
  if (Math.abs(yavg[i] - yavg[i - 1]) > 15 && Math.abs(yavg[i] - yavg[i + 1]) > 15 && (yavg[i] - yavg[i - 1]) * (yavg[i] - yavg[i + 1]) > 0) spikes.push(i);
}
const checks = [
  ['video codec h264', v.codec_name === 'h264', v.codec_name],
  ['pixel format yuv420p', v.pix_fmt === 'yuv420p', v.pix_fmt],
  ['1920x1080', v.width === 1920 && v.height === 1080, `${v.width}x${v.height}`],
  [`${fps} fps`, Math.abs(num / den - fps) < 0.01, v.r_frame_rate],
  ['audio stream (aac)', !!a && a.codec_name === 'aac', a ? `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch` : 'none'],
  [`duration ≈ ${D}s`, Math.abs(Number(info.format.duration) - D) < 0.15, Number(info.format.duration).toFixed(3)],
  ['no corrupted frames', spikes.length === 0, spikes.length ? `${spikes.length} suspect: ${spikes.slice(0, 12).join(', ')}` : `0 of ${yavg.length} frames flagged`],
  ['audio not silent', !/max_volume: -inf/.test(det) && /max_volume/.test(det), det.replace(/\n/g, ' | ')],
];
console.log('\nffprobe checks:');
let ok = true;
for (const [name, pass, val] of checks) {
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(24)} ${val}`);
  ok = ok && pass;
}
console.log(`\n${ok ? 'READY' : 'NOT READY'}: ${out}  (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
process.exit(ok ? 0 : 2);
