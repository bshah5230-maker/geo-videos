// Prepare a sports-show config for rendering: resolve "auto" hammer positions so the swing
// meets its target racer exactly, check nobody else runs through a hammer head, and copy the
// result to public/show/<id>/show.json.  Usage: npx tsx tools/show/prepare.ts <story.json> <id>
import fs from 'node:fs';
import path from 'node:path';
import {buildChoreo, HAMMER_ARM, HAMMER_PIVOT_Y, laneX} from '../../src/show/choreo';
import type {ShowConfig} from '../../src/show/types';

const [src, id] = process.argv.slice(2);
if (!src || !id) throw new Error('usage: prepare.ts <story.json> <id>');
const c = JSON.parse(fs.readFileSync(src, 'utf8')) as ShowConfig;
// Resolve z first with hits disabled (position before the hit is unaffected by it).
const ch0 = buildChoreo({...c, events: []});
for (const h of c.track.hammers) {
  if ((h.z as unknown) === 'auto') {
    const r = c.racers.find((x) => x.id === h.hitRacer)!;
    h.z = +(ch0.zAt(r, h.hitAt!) + 0.25 * (r.scale ?? 1)).toFixed(3);
    console.log(`hammer → z=${h.z} (meets #${r.bib} at sim ${h.hitAt})`);
  }
}
const ch = buildChoreo(c);
let bad = 0;
for (const h of c.track.hammers) {
  for (const r of c.racers) {
    if (r.id === h.hitRacer) continue;
    const t = ch.timeAtZ(r, h.z);
    if (t === null) continue;
    // sample ±0.25 s around the crossing: distance between head centre and the racer's torso
    for (let dt = -0.25; dt <= 0.25; dt += 0.02) {
      const a = ch.hammerAngle(h, t + dt);
      const hx = h.pivotX + HAMMER_ARM * Math.sin(a);
      const hy = HAMMER_PIVOT_Y - HAMMER_ARM * Math.cos(a);
      const s = r.scale ?? 1;
      const dz = ch.zAt(r, t + dt) - h.z;
      const dx = hx - laneX(c, r.lane);
      const top = 1.75 * s;
      const dy = hy < top ? 0 : hy - top;
      if (Math.hypot(dx, dz) < 1.25 && dy < 0.85) {
        console.log(`CLASH: #${r.bib} passes hammer at sim ${(t + dt).toFixed(2)} (dx ${dx.toFixed(2)}, head y ${hy.toFixed(2)})`);
        bad++;
        break;
      }
    }
  }
}
const out = path.join('public/show', id);
fs.mkdirSync(out, {recursive: true});
fs.writeFileSync(path.join(out, 'show.json'), JSON.stringify(c, null, 1));
console.log(`wrote ${out}/show.json · clashes: ${bad}`);
const lead = ch.leaders(c.gun + 6).map(({r, z}) => `#${r.bib} ${z.toFixed(1)}m`);
console.log('order at gun+6s:', lead.join(', '));
