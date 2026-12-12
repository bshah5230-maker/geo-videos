// One command for a tournament episode: beats → simulation → render → audio mix → final MP4.
//
//   npm run tournament -- <episode.json> [--fps 30] [--out out/name.mp4] [--skip-render]
//
// --fps 30 = preview, --fps 60 = final. Music: the episode's music.file if it has one (path
// relative to the episode file), otherwise an original track from music.py. Everything is
// verified with ffprobe at the end; the command fails if a check fails.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const args = process.argv.slice(2);
const epPath = args.find((a) => !a.startsWith('--') && a.endsWith('.json'));
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
if (!epPath) {
  console.error('usage: npm run tournament -- <episode.json> [--fps 30|60] [--out out/file.mp4]');
  process.exit(1);
}
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const fps = Number(opt('fps', 30));
const out = opt('out', `out/${ep.id}_gauntlet_${fps === 60 ? 'final' : `preview_${fps}fps`}.mp4`);
const work = path.join('out', 'tournament', ep.id);
fs.mkdirSync(work, {recursive: true});
const run = (cmd, a) => {
  console.log(`\n> ${cmd} ${a.join(' ')}`);
  execFileSync(cmd, a, {stdio: 'inherit'});
};
const probe = (file, a) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', ...a, file]).toString());
const t0 = Date.now();

// 1. Music (licensed file from the episode, or our own procedural track)
const videoSec = ep.acts.reduce((s, a) => s + a.videoDuration, 0);
let music = path.join(work, 'music.wav');
if (ep.music?.file) {
  music = path.resolve(path.dirname(epPath), ep.music.file);
} else {
  const bounds = [ep.acts[0].countdown ?? 0];
  let acc = 0;
  for (const a of ep.acts) {
    acc += a.videoDuration;
    bounds.push(acc);
  }
  run('python3', ['tools/tournaments/music.py', music, '--seconds', String(videoSec + 1), '--bpm', String(ep.music?.bpm ?? 120),
    '--seed', String(ep.music?.seed ?? 7), '--sections', bounds.slice(0, -1).join(',') + `,${videoSec - 1.5}`]);
}
// 2. Beats (librosa)
run('python3', ['tools/tournaments/beats.py', music, path.join(work, 'beats.json')]);
// 3. Simulation (Rapier, fixed timestep, fixed seed)
run('node', ['tools/tournaments/simulate.mjs', epPath, work, path.join(work, 'beats.json')]);
// 4. Stage data for Remotion
const stage = path.join('public', 'tournament', ep.id);
fs.mkdirSync(stage, {recursive: true});
for (const f of ['sim.json', 'events.json', 'beats.json']) fs.copyFileSync(path.join(work, f), path.join(stage, f));
// 5. Render (silent video)
const silent = path.join(work, `video_${fps}fps.mp4`);
if (!args.includes('--skip-render')) {
  const props = JSON.stringify({data: ep.id, fps, durationSec: videoSec});
  const r = ['remotion', 'render', 'src/index.ts', 'Tournament', silent, `--props=${props}`, '--codec=h264', '--pixel-format=yuv420p', '--muted', '--log=error'];
  if (process.env.REMOTION_BROWSER) r.push(`--browser-executable=${process.env.REMOTION_BROWSER}`);
  // One render tab by default: two tabs sharing software WebGL produced corrupted (tiled) frames.
  r.push(`--concurrency=${process.env.CONCURRENCY ?? 1}`);
  run('npx', r);
}
// 6. SFX from events.json, then FFmpeg mixes music + SFX and muxes with the video
const sfx = path.join(work, 'sfx.wav');
run('python3', ['tools/tournaments/sfx.py', path.join(work, 'events.json'), sfx, '--seconds', String(videoSec)]);
fs.mkdirSync(path.dirname(out), {recursive: true});
run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-i', music, '-i', sfx, '-filter_complex',
  `[1:a]atrim=0:${videoSec},asetpts=PTS-STARTPTS,volume=0.55,afade=t=out:st=${videoSec - 2}:d=2[m];[2:a]volume=1.0[s];[m][s]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]`,
  // Remotion's h264 comes out full-range (yuvj420p); convert to standard limited-range yuv420p.
  '-map', '0:v', '-map', '[a]', '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-color_range', 'tv',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', '-shortest', out]);

// 7. Verify with ffprobe
const info = probe(out, ['-show_streams', '-show_format']);
const v = info.streams.find((s) => s.codec_type === 'video');
const a = info.streams.find((s) => s.codec_type === 'audio');
const [num, den] = v.r_frame_rate.split('/').map(Number);
// Loudness check: ffmpeg's volumedetect prints mean/max volume on stderr.
const det = execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${out}" -af volumedetect -vn -f null - 2>&1 | grep -E "mean_volume|max_volume"`])
  .toString()
  .trim()
  .replace(/\[Parsed_volumedetect[^\]]*\]\s*/g, '');
// Corrupted-frame scan: an isolated brightness spike vs both neighbours means a bad capture.
// Act-transition flashes (±0.4 s around each boundary) are expected and skipped.
execFileSync('sh', ['-c', `ffmpeg -hide_banner -i "${out}" -vf "scale=160:90,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=${work}/yavg.txt" -an -f null - 2>/dev/null`]);
const yavg = [...fs.readFileSync(path.join(work, 'yavg.txt'), 'utf8').matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
const bounds = [];
{
  let acc = 0;
  for (const a of ep.acts) bounds.push((acc += a.videoDuration));
}
const spikes = [];
for (let i = 1; i < yavg.length - 1; i++) {
  const t = i / fps;
  if (bounds.some((b) => Math.abs(t - b) < 0.4)) continue;
  if (Math.abs(yavg[i] - yavg[i - 1]) > 15 && Math.abs(yavg[i] - yavg[i + 1]) > 15 && (yavg[i] - yavg[i - 1]) * (yavg[i] - yavg[i + 1]) > 0) spikes.push(i);
}
const checks = [
  ['video codec h264', v.codec_name === 'h264', v.codec_name],
  ['pixel format yuv420p', v.pix_fmt === 'yuv420p', v.pix_fmt],
  ['1920x1080', v.width === 1920 && v.height === 1080, `${v.width}x${v.height}`],
  [`${fps} fps`, Math.abs(num / den - fps) < 0.01, v.r_frame_rate],
  ['audio stream present (aac)', !!a && a.codec_name === 'aac', a ? `${a.codec_name} ${a.sample_rate}Hz ${a.channels}ch` : 'none'],
  [`duration ≈ ${videoSec}s`, Math.abs(Number(info.format.duration) - videoSec) < 0.15, Number(info.format.duration).toFixed(3)],
  ['no corrupted frames', spikes.length === 0, spikes.length ? `${spikes.length} suspect frames: ${spikes.slice(0, 12).join(', ')}` : `0 of ${yavg.length} frames flagged`],
  ['audio not silent', !/max_volume: -inf/.test(det) && /max_volume/.test(det), det.replace(/\n/g, ' | ')],
];
console.log('\nffprobe checks:');
let ok = true;
for (const [name, pass, val] of checks) {
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(28)} ${val}`);
  ok = ok && pass;
}
console.log(`\n${ok ? 'READY' : 'NOT READY'}: ${out}  (${((Date.now() - t0) / 60000).toFixed(1)} min)`);
process.exit(ok ? 0 : 2);
