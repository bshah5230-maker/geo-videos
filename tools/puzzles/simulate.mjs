// Physics pre-simulation for "Predict the Physics" puzzles (Rapier, Node, fixed timestep).
//
//   node tools/puzzles/simulate.mjs <episode.json> <outDir>
//
// Every puzzle is simulated, then checked against textbook theory. The script FAILS (exit 2) if
// a simulated result disagrees with theory, so a wrong outcome can never reach a video.
// Writes <outDir>/<puzzleId>.json (recorded frames + events + geometry) and verify.json.
//
// Sims available (puzzle.sim):
//   roll-race   objects (ball / cylinder / ring) rolling down one incline, side by side lanes
//   track-race  identical balls on differently shaped tracks between the same two points
//   domino-grow a row of dominoes, each `growth` times bigger than the last
import fs from 'node:fs';
import path from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';
import {dominoRun} from './domino.mjs';
import {GENERIC_SIMS} from './sims-generic.mjs';
import {autoFrame, objectSizes, trackPortrait, trackSize} from './framing.mjs';

const [epPath, outDir] = process.argv.slice(2);
if (!epPath || !outDir) {
  console.error('usage: node tools/puzzles/simulate.mjs <episode.json> <outDir>');
  process.exit(1);
}
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
fs.mkdirSync(outDir, {recursive: true});
await RAPIER.init();
const G = 9.81;
const REC_HZ = 240;
const r5 = (v) => Math.round(v * 1e5) / 1e5;

const quatX = (a) => ({x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2)});
const quatZ = (a) => ({x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2)});

// Record helper: per body flat array [x,y,z,qx,qy,qz,qw] per recorded frame.
const recorder = (bodies) => {
  const frames = bodies.map(() => []);
  return {
    frames,
    push() {
      bodies.forEach((b, i) => {
        const p = b.translation();
        const q = b.rotation();
        frames[i].push(r5(p.x), r5(p.y), r5(p.z), r5(q.x), r5(q.y), r5(q.z), r5(q.w));
      });
    },
  };
};

// ------------------------------------------------------------------ 1. roll race on an incline
const INERTIA_K = {ball: 2 / 5, cylinder: 1 / 2, ring: 1}; // I = k m r²  (about the rolling axis)

function rollRace(pz) {
  const P = pz.params;
  const th = (P.angleDeg * Math.PI) / 180;
  const L = P.length; // distance rolled along the ramp to the finish line
  const world = new RAPIER.World({x: 0, y: -G, z: 0});
  const DT = 1 / 960;
  world.timestep = DT;
  const d = {x: 0, y: -Math.sin(th), z: Math.cos(th)}; // down-slope
  const n = {x: 0, y: Math.cos(th), z: Math.sin(th)}; // surface normal
  const H = L * Math.sin(th);
  const top = {x: 0, y: H, z: 0}; // start line on the surface
  const hy = 0.05;
  const back = 0.6; // ramp extends a little above the start line
  const rampLen = L + back;
  const lanes = P.objects.length;
  const laneW = P.laneWidth ?? 0.62;
  const W = lanes * laneW + 0.2;
  const mid = (s) => ({x: top.x + d.x * s, y: top.y + d.y * s, z: top.z + d.z * s});
  const c = mid(L - rampLen / 2);
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(W / 2, hy, rampLen / 2)
      .setTranslation(c.x - n.x * hy, c.y - n.y * hy, c.z - n.z * hy)
      .setRotation(quatX(th))
      .setFriction(P.friction ?? 1.0),
  );
  // Floor (run-out) and a padded stop wall
  const zBottom = L * Math.cos(th);
  world.createCollider(RAPIER.ColliderDesc.cuboid(W / 2 + 2, 0.05, 6).setTranslation(0, -0.05, zBottom + 6).setFriction(P.friction ?? 1.0));
  const wallZ = zBottom + (P.runout ?? 2.6);
  world.createCollider(RAPIER.ColliderDesc.cuboid(W / 2, 0.25, 0.1).setTranslation(0, 0.25, wallZ + 0.1).setRestitution(0.15));

  const bodies = P.objects.map((o, i) => {
    const x = (i - (lanes - 1) / 2) * laneW;
    const ctr = {x: top.x + x + n.x * o.radius, y: top.y + n.y * o.radius, z: top.z + n.z * o.radius};
    const k = INERTIA_K[o.shape];
    const m = o.mass;
    const r = o.radius;
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(ctr.x, ctr.y, ctr.z).setCanSleep(false);
    let col;
    if (o.shape === 'ball') {
      col = RAPIER.ColliderDesc.ball(r);
      desc.setAdditionalMassProperties(m, {x: 0, y: 0, z: 0}, {x: k * m * r * r, y: k * m * r * r, z: k * m * r * r}, {x: 0, y: 0, z: 0, w: 1});
    } else {
      // Cylinder axis = body local Y; body rotated so local Y points along world X (rolling axis).
      const hw = o.width / 2;
      const b = Math.min(0.015, r * 0.12);
      col = RAPIER.ColliderDesc.roundCylinder(hw - b, r - b, b);
      desc.setRotation(quatZ(Math.PI / 2));
      const Iaxis = k * m * r * r;
      const Iperp = o.shape === 'ring' ? m * (r * r / 2 + o.width * o.width / 12) : m * (3 * r * r + o.width * o.width) / 12;
      desc.setAdditionalMassProperties(m, {x: 0, y: 0, z: 0}, {x: Iperp, y: Iaxis, z: Iperp}, {x: 0, y: 0, z: 0, w: 1});
    }
    const body = world.createRigidBody(desc);
    world.createCollider(col.setDensity(0).setFriction(P.friction ?? 1.0).setRestitution(0), body);
    return body;
  });

  const rec = recorder(bodies);
  const steps = Math.round((P.duration ?? 5) / DT);
  const every = Math.round(1 / DT / REC_HZ);
  const finish = P.objects.map(() => null);
  const wallHit = P.objects.map(() => null);
  const slip = P.objects.map(() => 0);
  const s0 = P.objects.map((o, i) => {
    const p = bodies[i].translation();
    return p.x * d.x + p.y * d.y + p.z * d.z;
  });
  rec.push();
  for (let k = 1; k <= steps; k++) {
    world.step();
    const t = k * DT;
    bodies.forEach((b, i) => {
      const p = b.translation();
      const s = p.x * d.x + p.y * d.y + p.z * d.z - s0[i];
      if (finish[i] === null && s >= L) finish[i] = t;
      if (finish[i] === null) {
        // rolling check on the ramp: |v - ω r| / v
        const v = b.linvel();
        const w = b.angvel();
        const speed = Math.hypot(v.x, v.y, v.z);
        if (speed > 0.3) slip[i] = Math.max(slip[i], Math.abs(speed - Math.abs(w.x) * P.objects[i].radius) / speed);
      }
      if (wallHit[i] === null && p.z + P.objects[i].radius > wallZ - 0.01) wallHit[i] = t;
    });
    if (k % every === 0) rec.push();
  }
  const theory = P.objects.map((o) => {
    const a = (G * Math.sin(th)) / (1 + INERTIA_K[o.shape]);
    return Math.sqrt((2 * L) / a);
  });
  const order = (arr) => arr.map((t, i) => ({t, k: P.objects[i].key})).sort((a, b) => a.t - b.t).map((x) => x.k).join('');
  const errs = finish.map((t, i) => Math.abs(t - theory[i]) / theory[i]);
  const verify = {
    sim: 'roll-race',
    finishSim: finish.map((t) => r5(t)),
    finishTheory: theory.map((t) => r5(t)),
    maxRelError: r5(Math.max(...errs)),
    maxSlip: r5(Math.max(...slip)),
    orderSim: order(finish),
    orderTheory: order(theory),
    masses: P.objects.map((o) => o.mass),
  };
  verify.pass = verify.orderSim === verify.orderTheory && verify.maxRelError < 0.02 && verify.maxSlip < 0.02;
  const events = [];
  finish.forEach((t, i) => events.push({t: r5(t), type: 'finish', key: P.objects[i].key, place: order(finish).indexOf(P.objects[i].key) + 1}));
  wallHit.forEach((t, i) => t !== null && events.push({t: r5(t), type: 'impact', key: P.objects[i].key, size: P.objects[i].mass, pos: [bodies[i].translation().x, 0.1, wallZ]}));
  return {
    out: {
      sim: 'roll-race', hz: REC_HZ, frames: rec.frames.length ? rec.frames[0].length / 7 : 0,
      geometry: {angle: th, length: L, back, width: W, laneW, top, wallZ, zBottom, hy},
      objects: P.objects, bodies: rec.frames, events,
    },
    verify,
  };
}

// ------------------------------------------------------------------ 2. track race (shapes)
function sampleTrack(kind, P) {
  const {H, Lz} = P;
  const pts = [];
  const N = 600;
  if (kind === 'straight') {
    for (let i = 0; i <= N; i++) pts.push([(Lz * i) / N, H - (H * i) / N]);
  } else if (kind === 'cycloid') {
    // Cycloid z = zc + R(φ - sin φ), y = yc - R(1 - cos φ), entered at φ0 (start slope angle)
    const phi0 = 2 * Math.atan(1 / Math.tan((P.startSlopeDeg * Math.PI) / 180));
    const ratio = (p1) => ((p1 - Math.sin(p1)) - (phi0 - Math.sin(phi0))) / (Math.cos(phi0) - Math.cos(p1));
    let lo = phi0 + 1e-3;
    let hi = 2 * Math.PI - 1e-3;
    for (let k = 0; k < 80; k++) {
      const m = (lo + hi) / 2;
      if (ratio(m) < Lz / H) lo = m;
      else hi = m;
    }
    const phi1 = (lo + hi) / 2;
    const R = H / (Math.cos(phi0) - Math.cos(phi1));
    const zc = -R * (phi0 - Math.sin(phi0));
    const yc = H + R * (1 - Math.cos(phi0));
    for (let i = 0; i <= N; i++) {
      const p = phi0 + ((phi1 - phi0) * i) / N;
      pts.push([zc + R * (p - Math.sin(p)), yc - R * (1 - Math.cos(p))]);
    }
    P._cycloid = {phi0, phi1, R};
  } else if (kind === 'steep') {
    const a = (P.steepDeg * Math.PI) / 180;
    const rho = P.filletRadius;
    const dir = [Math.cos(a), -Math.sin(a)];
    // fillet centre (zf, rho) at distance rho from the line through (0,H) with direction dir
    const nrm = [Math.sin(a), Math.cos(a)]; // normal pointing up-right of the line
    // centre = point on line + rho*nrm, with centre.y = rho
    const s = (H + rho * nrm[1] - rho) / -dir[1] - 0; // param where (0,H)+s*dir + rho*nrm has y=rho
    const zf = s * dir[0] + rho * nrm[0];
    const tLine = [s * dir[0], H + s * dir[1]]; // tangent point on the line
    const tFloor = [zf, 0];
    const lineLen = Math.hypot(tLine[0], tLine[1] - H);
    const arcAng = a;
    const arcLen = rho * arcAng;
    const flatLen = Lz - zf;
    if (flatLen < 0) throw new Error('steep track: fillet does not fit');
    const total = lineLen + arcLen + flatLen;
    for (let i = 0; i <= N; i++) {
      const u = (total * i) / N;
      if (u <= lineLen) pts.push([dir[0] * u, H + dir[1] * u]);
      else if (u <= lineLen + arcLen) {
        const ang = -Math.PI / 2 - a + (u - lineLen) / rho; // from line tangent point round to the floor
        pts.push([zf + rho * Math.cos(ang), rho + rho * Math.sin(ang)]);
      } else pts.push([zf + (u - lineLen - arcLen), 0]);
    }
    void tFloor;
  }
  // lead-in: a short piece above the start along the start tangent, so the ball rests on the
  // inside of the mesh (not on its boundary edge). The race starts at the original start point.
  const [za, ya] = pts[0];
  const [zb, yb] = pts[3];
  const tl = Math.hypot(zb - za, yb - ya);
  const lead = [];
  for (let i = 12; i >= 1; i--) lead.push([za - ((zb - za) / tl) * 0.01 * i, ya - ((yb - ya) / tl) * 0.01 * i]);
  pts.unshift(...lead);
  P._start = lead.length;
  // run-out after the end point
  const ro = P.runout ?? 1.6;
  for (let i = 1; i <= 40; i++) pts.push([Lz + (ro * i) / 40, 0]);
  return pts;
}

// Theory: ball rolling without slipping, energy ½(7/5)mv² = mgΔh; time = ∫ ds / v along the
// path of the ball's centre (offset of the track by r along its normal).
function rollTimeTheory(allPts, r, Lz, start) {
  const pts = allPts.slice(start);
  const ctr = offsetPath(pts, r);
  const y0 = ctr[0][1];
  let t = 0;
  for (let i = 1; i < ctr.length; i++) {
    const [z0, ya] = ctr[i - 1];
    const [z1, yb] = ctr[i];
    const ds = Math.hypot(z1 - z0, yb - ya);
    const va = Math.sqrt(Math.max(0, (10 / 7) * G * (y0 - ya)));
    const vb = Math.sqrt(Math.max(0, (10 / 7) * G * (y0 - yb)));
    if (i === 1) {
      // from rest: constant-acceleration start over the first segment
      const sinA = (ya - yb) / ds;
      t += Math.sqrt((2 * ds) / ((5 / 7) * G * sinA));
    } else t += (2 * ds) / (va + vb);
    if (pts[i][0] >= Lz) return t;
  }
  return t;
}

function offsetPath(pts, r) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const tz = b[0] - a[0];
    const ty = b[1] - a[1];
    const l = Math.hypot(tz, ty);
    return [p[0] - (ty / l) * r, p[1] + (tz / l) * r];
  });
}

function trackRace(pz) {
  const P = pz.params;
  const world = new RAPIER.World({x: 0, y: -G, z: 0});
  const DT = 1 / 1200;
  world.timestep = DT;
  const laneW = P.laneWidth ?? 0.8;
  const r = P.ballRadius;
  const half = P.trackHalfWidth ?? 0.16;
  const tracks = P.tracks.map((t, i) => {
    const pts = sampleTrack(t.shape, P);
    return {...t, x: (i - (P.tracks.length - 1) / 2) * laneW, pts, start: P._start};
  });
  for (const tr of tracks) {
    const verts = [];
    const idx = [];
    const n = tr.pts.length;
    tr.pts.forEach(([z, y]) => verts.push(tr.x - half, y, z, tr.x + half, y, z));
    for (let i = 0; i < n - 1; i++) {
      const a = 2 * i;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    // side rails (inner faces) keep the ball honest if it drifts sideways
    const base = verts.length / 3;
    tr.pts.forEach(([z, y]) => verts.push(tr.x - half, y, z, tr.x - half, y + 0.06, z, tr.x + half, y, z, tr.x + half, y + 0.06, z));
    for (let i = 0; i < n - 1; i++) {
      const a = base + 4 * i;
      idx.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
      idx.push(a + 2, a + 6, a + 3, a + 3, a + 6, a + 7);
    }
    const desc = RAPIER.ColliderDesc.trimesh(new Float32Array(verts), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(P.friction ?? 1.0);
    world.createCollider(desc);
    // end bumper
    const endZ = P.Lz + (P.runout ?? 1.6);
    world.createCollider(RAPIER.ColliderDesc.cuboid(half, 0.1, 0.05).setTranslation(tr.x, 0.1, endZ + 0.05).setRestitution(0.2));
    tr.endZ = endZ;
  }
  const bodies = tracks.map((tr) => {
    const [z0, y0] = tr.pts[tr.start];
    const [z1, y1] = tr.pts[tr.start + 1];
    const l = Math.hypot(z1 - z0, y1 - y0);
    const nz = -(y1 - y0) / l;
    const ny = (z1 - z0) / l;
    const m = P.ballMass;
    const I = 0.4 * m * r * r;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(tr.x, y0 + ny * (r + 0.0005), z0 + nz * (r + 0.0005))
        .setAdditionalMassProperties(m, {x: 0, y: 0, z: 0}, {x: I, y: I, z: I}, {x: 0, y: 0, z: 0, w: 1})
        .setCanSleep(false),
    );
    world.createCollider(RAPIER.ColliderDesc.ball(r).setDensity(0).setFriction(P.friction ?? 1.0).setRestitution(0), body);
    return body;
  });
  const rec = recorder(bodies);
  const steps = Math.round((P.duration ?? 3) / DT);
  const every = Math.round(1 / DT / REC_HZ);
  const finish = tracks.map(() => null);
  const bump = tracks.map(() => null);
  const slip = tracks.map(() => 0);
  const slipAt = tracks.map(() => null);
  rec.push();
  for (let k = 1; k <= steps; k++) {
    world.step();
    const t = k * DT;
    bodies.forEach((b, i) => {
      const p = b.translation();
      if (finish[i] === null && p.z >= P.Lz) finish[i] = t;
      if (bump[i] === null && p.z + r >= tracks[i].endZ - 0.005) bump[i] = t;
      if (finish[i] === null) {
        const v = b.linvel();
        const w = b.angvel();
        const sp = Math.hypot(v.x, v.y, v.z);
        const sl = sp > 0.5 ? Math.abs(sp - Math.abs(w.x) * r) / sp : 0;
        if (sl > slip[i]) {
          slip[i] = sl;
          slipAt[i] = [r5(t), r5(sp), r5(w.x), r5(w.y), r5(w.z)];
        }
      }
    });
    if (k % every === 0) rec.push();
  }
  const theory = tracks.map((tr) => rollTimeTheory(tr.pts, r, P.Lz, tr.start));
  const keys = P.tracks.map((t) => t.key);
  const order = (arr) => arr.map((t, i) => ({t, k: keys[i]})).sort((a, b) => a.t - b.t).map((x) => x.k).join('');
  const errs = finish.map((t, i) => Math.abs(t - theory[i]) / theory[i]);
  const verify = {
    sim: 'track-race',
    finishSim: finish.map(r5),
    finishTheory: theory.map(r5),
    maxRelError: r5(Math.max(...errs)),
    maxSlip: r5(Math.max(...slip)),
    orderSim: order(finish),
    orderTheory: order(theory),
    cycloid: P._cycloid,
    slipPerTrack: slip.map(r5),
    slipAt,
  };
  verify.pass = verify.orderSim === verify.orderTheory && verify.maxRelError < 0.03 && verify.maxSlip < 0.05;
  const events = [];
  finish.forEach((t, i) => events.push({t: r5(t), type: 'finish', key: keys[i], place: order(finish).indexOf(keys[i]) + 1}));
  bump.forEach((t, i) => t !== null && events.push({t: r5(t), type: 'impact', key: keys[i], size: 1, pos: [tracks[i].x, 0.1, tracks[i].endZ]}));
  return {
    out: {
      sim: 'track-race', hz: REC_HZ, frames: rec.frames[0].length / 7,
      geometry: {tracks: tracks.map((t) => ({key: t.key, shape: t.shape, x: t.x, color: t.color, start: t.start, pts: t.pts.map(([z, y]) => [r5(z), r5(y)]), endZ: t.endZ})), half, r, Lz: P.Lz, H: P.H},
      objects: P.tracks, bodies: rec.frames, events,
    },
    verify,
  };
}

// ------------------------------------------------------------------ 3. growing dominoes
function dominoGrow(pz) {
  const P = pz.params;
  const main = dominoRun(P, true);
  const allFell = main.landed.every((t) => t !== null);
  // Robustness: does the outcome hold if the spacing changes ±20%?
  const robust = [];
  for (const f of [0.8, 0.9, 1.1, 1.2]) {
    const r = dominoRun({...P, gap: P.gap * f, duration: P.duration + 4}, false);
    robust.push({gapFactor: f, fell: r.landed.filter((t) => t !== null).length});
  }
  const energyRatio = P.growth ** 4; // potential energy ∝ m·h ∝ size⁴ (same proportions & material)
  const verify = {
    sim: 'domino-grow',
    count: P.count,
    heights: main.dims.map((d) => r5(d.h)),
    fell: main.landed.filter((t) => t !== null).length,
    landedAt: main.landed.map((t) => (t === null ? null : r5(t))),
    allFell,
    robustness: robust,
    energyStepRatio: r5(energyRatio),
    energyTotalRatio: Number((energyRatio ** (P.count - 1)).toPrecision(3)),
    theoryNote: 'Whitehead (1983): a domino can topple one about 1.5x larger; growth here = ' + P.growth,
  };
  verify.pass = allFell === (pz.answerIsYes ?? true);
  const events = [];
  main.touched.forEach((t, i) => t !== null && events.push({t: r5(t), type: 'hit', index: i, size: main.dims[i].h}));
  main.landed.forEach((t, i) => {
    if (t === null) return;
    const p = main.bodies[i].translation();
    events.push({t: r5(t + 0.0), type: 'impact', index: i, size: main.dims[i].h, pos: [p.x + main.dims[i].h * 0.45, 0.05, 0]});
  });
  return {
    out: {sim: 'domino-grow', hz: REC_HZ, frames: main.rec.frames[0].length / 7, geometry: {dims: main.dims}, objects: [], bodies: main.rec.frames, events, palette: P.palette},
    verify,
  };
}

// ------------------------------------------------------------------ run all puzzles
const SIMS = {'roll-race': rollRace, 'track-race': trackRace, 'domino-grow': dominoGrow, ...GENERIC_SIMS};
const report = {};
let ok = true;
for (const pz of [...ep.puzzles, ...(ep.teaser ? [ep.teaser] : [])]) {
  const t0 = Date.now();
  const {out, verify} = SIMS[pz.sim](pz);
  // frame the action, not the room: every generic shot is fitted to the moving objects
  if (out.generic) {
    const hand = JSON.parse(JSON.stringify(out.cams));
    const fo = {...(pz.frame ?? {}), hookT: ep.hook?.puzzle === pz.id ? [ep.hook.from, ep.hook.to] : null};
    autoFrame(out, fo);
    const sz = (o, cam) => Math.min(...objectSizes(o, cam).map((x) => x.frac));
    out.sizes = {wide: sz(out, out.cams.wide), reveal: sz(out, out.cams.reveal), replay: out.cams.replay ? sz(out, out.cams.replay) : null};
    // the same shots framed for a 9:16 Short
    const p = {...out, cams: hand};
    autoFrame(p, {...fo, ...(pz.framePortrait ?? {}), portrait: true, replayT: pz.replay ? [pz.replay.from, pz.replay.to] : null});
    out.camsP = p.cams;
    out.sizesP = {wide: sz(p, p.cams.wide), reveal: sz(p, p.cams.reveal)};
    // Shorts: a tracking 9:16 camera of their own (frameShort: focus, main, replayFocus, dir, ...)
    if (ep.format === 'short') {
      const fs0 = pz.frameShort ?? {};
      const q0 = pz.questionSim?.[1] ?? 0;
      const revEnd = pz.reveal ? pz.reveal[pz.reveal.length - 1].to : q0 + 1;
      out.camsP.track = trackPortrait(out, fs0);
      if (fs0.revealFocus) out.camsP.trackReveal = trackPortrait(out, {...fs0, until: undefined, focusAfter: fs0.revealFocusAfter, band: fs0.revealBand ?? fs0.band, include: fs0.revealInclude ?? fs0.include, dir: fs0.revealDir ?? fs0.dir, focus: fs0.revealFocus, main: fs0.revealMain ?? fs0.revealFocus[0].split('#')[0]});
      if (fs0.replayFocus) out.camsP.trackReplay = trackPortrait(out, {...fs0, until: undefined, band: fs0.replayBand ?? fs0.revealBand ?? fs0.band, include: fs0.replayInclude ?? fs0.include, dir: fs0.replayDir ?? fs0.revealDir ?? fs0.dir, focus: fs0.replayFocus, main: fs0.replayMain ?? fs0.replayFocus[0].split('#')[0]});
      // optional own camera for the answer (live action after the reveal), e.g. to see a rider's face
      if (fs0.answerDir) out.camsP.trackAnswer = trackPortrait(out, {...fs0, until: undefined, band: fs0.answerBand ?? fs0.revealBand ?? fs0.band, include: fs0.revealInclude ?? fs0.include, dir: fs0.answerDir, focus: fs0.revealFocus ?? fs0.focus, main: fs0.revealMain ?? fs0.main});
      const first = Math.min(...out.events.map((e) => e.t));
      const hookEnd = pz.questionSim ? q0 : pz.shortHook ?? 0.5 * first;
      out.shortHook = Math.floor(hookEnd * 1000) / 1000;
      const tv = out.camsP.trackReveal ?? out.camsP.track;
      const tr = out.camsP.trackReplay ?? tv;
      out.sizesP = {
        hook: trackSize(out.camsP.track, 0, hookEnd),
        question: trackSize(out.camsP.track, q0, q0),
        reveal: trackSize(tv, q0, revEnd),
        replay: pz.replay ? trackSize(tr, pz.replay.from, pz.replay.to) : null,
        main: out.camsP.track.main,
      };
    }
  }
  fs.writeFileSync(path.join(outDir, `${pz.id}.json`), JSON.stringify(out));
  report[pz.id] = verify;
  ok = ok && verify.pass;
  console.log(`${pz.id} (${pz.sim}) ${verify.pass ? 'PASS' : 'FAIL'} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  console.log('   ', JSON.stringify(verify));
}
fs.writeFileSync(path.join(outDir, 'verify.json'), JSON.stringify(report, null, 1));
if (!ok) {
  console.error('\nA simulation disagrees with theory: fix the simulation, never the outcome.');
  process.exit(2);
}
