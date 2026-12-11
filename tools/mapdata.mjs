// Build the map data for one story.
//
//   node tools/mapdata.mjs path/to/story.json
//
// Reads the story's "data" name and "bbox", downloads Natural Earth 1:10m layers
// (public domain, cached in .cache/naturalearth), clips them to the bbox plus a
// margin, and writes public/generated/<data>.json for the MapStory renderer.
import fs from 'node:fs';
import path from 'node:path';
import bboxClip from '@turf/bbox-clip';

const LAYERS = {
  land: 'ne_10m_land',
  lakes: 'ne_10m_lakes',
  rivers: 'ne_10m_rivers_lake_centerlines',
  countries: 'ne_10m_admin_0_boundary_lines_land',
};
const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/';
const CACHE = '.cache/naturalearth';

const storyPath = process.argv[2];
if (!storyPath) {
  console.error('usage: node tools/mapdata.mjs path/to/story.json');
  process.exit(1);
}
const story = JSON.parse(fs.readFileSync(storyPath, 'utf8'));
if (!story.data || !story.bbox) throw new Error('story needs "data" and "bbox"');

// Margin so camera moves near the edge never show empty space.
const [x0, y0, x1, y1] = story.bbox;
const mx = (x1 - x0) * 0.35;
const my = (y1 - y0) * 0.35;
const clip = [Math.max(-180, x0 - mx), Math.max(-85, y0 - my), Math.min(180, x1 + mx), Math.min(85, y1 + my)];

const overlaps = (f) => {
  const c = [];
  const walk = (a) => (typeof a[0] === 'number' ? c.push(a) : a.forEach(walk));
  walk(f.geometry.coordinates);
  let a = 180, b = 90, d = -180, e = -90;
  for (const [x, y] of c) { a = Math.min(a, x); b = Math.min(b, y); d = Math.max(d, x); e = Math.max(e, y); }
  return !(d < clip[0] || a > clip[2] || e < clip[1] || b > clip[3]);
};

const round = (geom) => {
  const r = (a) => (typeof a[0] === 'number' ? [+a[0].toFixed(4), +a[1].toFixed(4)] : a.map(r));
  return {...geom, coordinates: r(geom.coordinates)};
};

async function layer(name) {
  fs.mkdirSync(CACHE, {recursive: true});
  const file = path.join(CACHE, name + '.geojson');
  if (!fs.existsSync(file)) {
    process.stdout.write(`downloading ${name} … `);
    const res = await fetch(BASE + name + '.geojson');
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    console.log('ok');
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const out = {bbox: story.bbox, clip, credit: 'Made with Natural Earth. Free vector and raster map data @ naturalearthdata.com.'};
for (const [key, name] of Object.entries(LAYERS)) {
  const fc = await layer(name);
  const features = [];
  for (const f of fc.features) {
    if (!f.geometry || !overlaps(f)) continue;
    const clipped = bboxClip(f, clip);
    const g = clipped.geometry;
    if (!g || !g.coordinates || g.coordinates.length === 0) continue;
    features.push({
      type: 'Feature',
      properties: {name: f.properties.name_en || f.properties.name || '', rank: f.properties.scalerank ?? null},
      geometry: round(g),
    });
  }
  out[key] = {type: 'FeatureCollection', features};
  console.log(`${key}: ${features.length} features`);
}

fs.mkdirSync('public/generated', {recursive: true});
const dest = `public/generated/${story.data}.json`;
fs.writeFileSync(dest, JSON.stringify(out));
console.log(`wrote ${dest} (${(fs.statSync(dest).size / 1e6).toFixed(2)} MB)`);
