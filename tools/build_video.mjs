// Build a whole video from a manifest of scenes.
//
//   node tools/build_video.mjs path/to/video.json [out.mp4]
//
// Manifest (paths are relative to the manifest's folder):
// {
//   "crossfade": 0.5,                       // seconds between scenes
//   "music": "assets/music.mp3",            // optional; faded out at the end
//   "musicVolume": 0.8,
//   "scenes": [
//     {"type": "map",   "file": "scenes/s01.json"},                       // MapStory
//     {"type": "manim", "file": "scenes/s04.py", "scene": "CrossSection"} // Manim
//   ]
// }
// Every scene is rendered at 1920x1080, 30 fps, then joined with crossfades.
// Set REMOTION_BROWSER to use a local Chrome (optional).
// Set ONLY=5,7 to re-render just those scenes (0-based) and reuse the rest from out/scenes.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const manifestPath = process.argv[2];
if (!manifestPath) {
  console.error('usage: node tools/build_video.mjs path/to/video.json [out.mp4]');
  process.exit(1);
}
const outFile = process.argv[3] ?? 'out/video.mp4';
const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const base = path.dirname(manifestPath);
const work = 'out/scenes';
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',').map(Number)) : null;
if (!only) fs.rmSync(work, {recursive: true, force: true});
fs.mkdirSync(work, {recursive: true});

const run = (cmd, args) => {
  console.log('>', cmd, args.join(' '));
  execFileSync(cmd, args, {stdio: 'inherit'});
};
const duration = (f) =>
  parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

const parts = [];
m.scenes.forEach((s, i) => {
  const src = path.join(base, s.file);
  const raw = path.join(work, `raw-${String(i).padStart(2, '0')}.mp4`);
  const kept = path.join(work, `scene-${String(i).padStart(2, '0')}.mp4`);
  if (only && !only.has(i) && fs.existsSync(kept)) {
    console.log(`reusing scene ${i}`);
    parts.push(kept);
    return;
  }
  if (s.type === 'map') {
    run('node', ['tools/mapdata.mjs', src]);
    const args = ['remotion', 'render', 'src/index.ts', 'MapStory', raw, `--props=${src}`, '--log=error'];
    if (process.env.REMOTION_BROWSER) args.push(`--browser-executable=${process.env.REMOTION_BROWSER}`);
    run('npx', args);
  } else if (s.type === 'manim') {
    const media = path.join(work, 'manim');
    run('manim', ['-qh', '--fps', '30', '-r', '1920,1080', '--format', 'mp4', '--media_dir', media, '-o', `s${i}`, src, s.scene]);
    const found = execFileSync('find', [media, '-name', `s${i}.mp4`]).toString().trim().split('\n')[0];
    fs.copyFileSync(found, raw);
  } else {
    throw new Error(`unknown scene type: ${s.type}`);
  }
  // Normalise: same size, rate and pixel format, video only.
  const norm = path.join(work, `scene-${String(i).padStart(2, '0')}.mp4`);
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-an', '-vf', 'scale=1920:1080,fps=30,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', norm]);
  parts.push(norm);
});

// Join with crossfades.
const cf = m.crossfade ?? 0.5;
const durs = parts.map(duration);
let filter = '';
let last = '[0:v]';
let offset = 0;
for (let i = 1; i < parts.length; i++) {
  offset += durs[i - 1] - cf;
  const label = i === parts.length - 1 ? '[v]' : `[x${i}]`;
  filter += `${last}[${i}:v]xfade=transition=fade:duration=${cf}:offset=${offset.toFixed(3)}${label};`;
  last = label;
}
const total = durs.reduce((a, b) => a + b, 0) - cf * (parts.length - 1);
const inputs = parts.flatMap((p) => ['-i', p]);
const args = ['-y', '-loglevel', 'error', ...inputs];
let maps;
if (parts.length === 1) {
  filter = '[0:v]null[v];';
}
if (m.music) {
  args.push('-stream_loop', '-1', '-i', path.join(base, m.music));
  const vol = m.musicVolume ?? 0.8;
  filter += `[${parts.length}:a]atrim=0:${total.toFixed(3)},volume=${vol},afade=t=in:d=1,afade=t=out:st=${(total - 3).toFixed(3)}:d=3[a]`;
  maps = ['-map', '[v]', '-map', '[a]'];
} else {
  args.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
  filter = filter.replace(/;$/, '');
  maps = ['-map', '[v]', '-map', `${parts.length}:a`];
}
fs.mkdirSync(path.dirname(outFile), {recursive: true});
run('ffmpeg', [...args, '-filter_complex', filter.replace(/;$/, ''), ...maps, '-c:v', 'libx264', '-preset', 'veryfast',
  '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', outFile]);
console.log(`done: ${outFile} (${total.toFixed(1)} s)`);
