// Deterministic physics pre-simulation for tournament episodes (Rapier, Node).
//
//   node tools/tournaments/simulate.mjs <episode.json> <outDir> [beats.json]
//
// Fixed timestep (episode.simHz), fixed seed, no Math.random. Writes:
//   <outDir>/sim.json     static arena description + every moving body per recorded frame
//   <outDir>/events.json  knocks, jumps, eliminations, checkpoints, finishes, stomps, trails…
// Each act runs (videoDuration - slowmo.extraPerAct) seconds of simulation; one window per act
// is later played at slowmo.factor so every act fills exactly videoDuration of video.
// Remotion only plays this data back, so renders are frame-exact.
import fs from 'node:fs';
import path from 'node:path';
import RAPIER from '@dimforge/rapier3d-compat';

const [epPath, outDir, beatsPath] = process.argv.slice(2);
if (!epPath || !outDir) {
  console.error('usage: node tools/tournaments/simulate.mjs <episode.json> <outDir> [beats.json]');
  process.exit(1);
}
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
if (process.env.SEED) ep.seed = Number(process.env.SEED); // for seed search only; the episode file holds the chosen seed
const beats = beatsPath && fs.existsSync(beatsPath) ? JSON.parse(fs.readFileSync(beatsPath, 'utf8')).beats : [];

// ------------------------------------------------------------ deterministic RNG
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(ep.seed);
const rand = (a, b) => a + (b - a) * rng();
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;

await RAPIER.init();
const SIM_HZ = ep.simHz ?? 120;
const REC_HZ = ep.recordHz ?? 60;
const DT = 1 / SIM_HZ;
const REC_EVERY = Math.round(SIM_HZ / REC_HZ);
const G = 9.81;
const SLOW = ep.slowmo?.factor ?? 0.35;
const EXTRA = ep.slowmo?.extraPerAct ?? 1.5;
const WINDOW = EXTRA / (1 / SLOW - 1); // sim seconds played slowly per act

const world = new RAPIER.World({x: 0, y: -G, z: 0});
world.timestep = DT;
const queue = new RAPIER.EventQueue(true);

// ------------------------------------------------------------ arenas (static)
const ARENA_SPACING = 80;
const groundHandles = new Set();
const colliderOwner = new Map(); // handle -> {kind, index}
const arenas = ep.acts.map((act, i) => {
  const a = act.arena;
  const th = ((a.slopeDeg ?? 0) * Math.PI) / 180;
  const origin = [i * ARENA_SPACING, i === 2 ? 30 : 0, 0]; // ice bridge floats high
  const fwd = [0, Math.sin(th), Math.cos(th)];
  const up = [0, Math.cos(th), -Math.sin(th)];
  const q = [Math.sin(-th / 2), 0, 0, Math.cos(-th / 2)];
  const at = (x, z, h = 0) => [origin[0] + x, origin[1] + fwd[1] * z + up[1] * h, origin[2] + fwd[2] * z + up[2] * h];
  return {act, a, i, th, origin, fwd, up, q, at, statics: [], length: a.length, width: a.width};
});

const addStatic = (arena, desc, pos, rot, kind, visual) => {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...pos).setRotation({x: rot[0], y: rot[1], z: rot[2], w: rot[3]}));
  const c = world.createCollider(desc, body);
  groundHandles.add(c.handle);
  colliderOwner.set(c.handle, {kind});
  arena.statics.push({kind, pos: pos.map(r3), rot: rot.map(r4), ...visual});
  return c;
};

for (const ar of arenas) {
  const {a, at, q, width: w, length: L} = ar;
  const surf = ar.act.surface;
  // Track slab: top surface at local height 0.
  addStatic(ar, RAPIER.ColliderDesc.cuboid(w / 2, 0.5, L / 2 + 6).setFriction(0.6), at(0, L / 2 - 6, -0.5), q, 'track',
    {size: [w, 1, L + 12], surface: surf});
  if (a.walls) {
    for (const s of [-1, 1]) {
      addStatic(ar, RAPIER.ColliderDesc.cuboid(1.5, 6, L / 2 + 6), at(s * (w / 2 + 1.5), L / 2 - 6, 5.5), q, 'wall', {size: [3, 12, L + 12]});
    }
  }
  // Back stop behind the start line.
  addStatic(ar, RAPIER.ColliderDesc.cuboid(w / 2 + 3, 2, 0.5), at(0, -13, 1.5), q, 'stop', {size: [w + 6, 4, 1], hidden: true});
  for (const o of a.obstacles ?? []) {
    if (o.type === 'rocks') {
      for (let k = 0; k < o.count; k++) {
        const s = rand(o.size[0], o.size[1]);
        const x = rand(-w / 2 + 1, w / 2 - 1);
        const z = rand(o.zFrom, o.zTo);
        // Half-buried rounded rock: a bump to climb over, not a wall.
        addStatic(ar, RAPIER.ColliderDesc.ball(s).setFriction(0.8), at(x, z, -s * 0.55), q, 'rock', {size: [2 * s, 2 * s, 2 * s], seed: k, buried: 0.55});
      }
    }
  }
  if (a.finishZ) ar.finishZ = a.finishZ;
}

// ------------------------------------------------------------ moving obstacles
const objects = []; // {id, kind, act, body, update(t), dims}
const addObject = (o) => {
  objects.push(o);
  return o;
};
for (const ar of arenas) {
  const {a, at, q, width: w} = ar;
  for (const o of a.obstacles ?? []) {
    if (o.type === 'hurdles') {
      const segs = Math.round(w / o.segment);
      for (const z of o.z) {
        for (let s = 0; s < segs; s++) {
          const x = -w / 2 + o.segment * (s + 0.5);
          const pos = at(x, z, o.height / 2);
          const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...pos).setCanSleep(true));
          const c = world.createCollider(RAPIER.ColliderDesc.cuboid(o.segment / 2 - 0.08, o.height / 2, 0.08).setMass(o.mass).setFriction(0.5), body);
          colliderOwner.set(c.handle, {kind: 'hurdle'});
          addObject({id: `h${objects.length}`, kind: 'hurdle', act: ar.i, body, dims: [o.segment - 0.16, o.height, 0.16], z, x});
        }
      }
    } else if (o.type === 'pendulum') {
      const pivot = at(0, o.z, o.pivotY);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...pivot));
      const c = world.createCollider(RAPIER.ColliderDesc.cuboid(o.head, o.head, o.head * 0.9).setTranslation(0, -o.length, 0), body);
      colliderOwner.set(c.handle, {kind: 'pendulum'});
      const amp = (o.ampDeg * Math.PI) / 180;
      addObject({id: `p${objects.length}`, kind: 'pendulum', act: ar.i, body, dims: [o.head * 2, o.length, o.head * 1.8], z: o.z,
        update: (t) => {
          const ang = amp * Math.sin((2 * Math.PI * t) / o.period + o.phase);
          body.setNextKinematicRotation({x: 0, y: 0, z: Math.sin(ang / 2), w: Math.cos(ang / 2)});
        }});
    } else if (o.type === 'bumper') {
      const base = at(0, o.z, o.size[1] / 2);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...base));
      const c = world.createCollider(RAPIER.ColliderDesc.cuboid(o.size[0] / 2, o.size[1] / 2, o.size[2] / 2).setRestitution(0.6), body);
      colliderOwner.set(c.handle, {kind: 'bumper'});
      addObject({id: `b${objects.length}`, kind: 'bumper', act: ar.i, body, dims: o.size, z: o.z,
        update: (t) => {
          const x = o.amp * Math.sin((2 * Math.PI * t) / o.period + o.phase);
          body.setNextKinematicTranslation({x: base[0] + x, y: base[1], z: base[2]});
        }});
    } else if (o.type === 'sweeper') {
      const base = at(0, o.z, o.height);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...base));
      const c = world.createCollider(RAPIER.ColliderDesc.cuboid(o.length, 0.22, 0.22).setRestitution(0.4), body);
      colliderOwner.set(c.handle, {kind: 'sweeper'});
      addObject({id: `s${objects.length}`, kind: 'sweeper', act: ar.i, body, dims: [o.length * 2, 0.44, 0.44], z: o.z,
        update: (t) => {
          const ang = o.phase + o.speed * t;
          body.setNextKinematicRotation({x: 0, y: Math.sin(ang / 2), z: 0, w: Math.cos(ang / 2)});
        }});
    } else if (o.type === 'boss') {
      const [hx, hy, hz] = o.size;
      const base = at(0, o.z, hy);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...base));
      const c = world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz), body);
      colliderOwner.set(c.handle, {kind: 'boss'});
      const boss = addObject({id: 'boss', kind: 'boss', act: ar.i, body, dims: [hx * 2, hy * 2, hz * 2], z: o.z, cfg: o, base, lastStomp: -1,
        update: (t) => {
          const x = o.stride * Math.sin((2 * Math.PI * t) / o.period);
          const ph = (t % o.stompEvery) / o.stompEvery; // 0..1, lifted mid-cycle
          const lift = 0.9 * Math.sin(Math.PI * ph) ** 2;
          body.setNextKinematicTranslation({x: base[0] + x, y: base[1] + lift, z: base[2]});
          boss.phase = ph;
          boss.x = x;
        }});
    } else if (o.type === 'boulders') {
      for (let k = 0; k < o.pool; k++) {
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(ar.origin[0], -500 - k * 5, 0).setGravityScale(0).setCcdEnabled(true));
        const c = world.createCollider(RAPIER.ColliderDesc.ball(o.radius).setMass(o.mass).setFriction(0.9).setRestitution(0.2), body);
        colliderOwner.set(c.handle, {kind: 'boulder'});
        addObject({id: `bo${objects.length}`, kind: 'boulder', act: ar.i, body, dims: [o.radius * 2, o.radius * 2, o.radius * 2], active: false, cfg: o, k});
      }
    }
  }
}

// ------------------------------------------------------------ racers
const racers = ep.racers.map((r, idx) => {
  const A = ep.archetypes[r.archetype];
  const vary = 1 + rand(-0.04, 0.04);
  const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(0, -1000 - idx * 4, 0).lockRotations().setLinearDamping(0.05).setCcdEnabled(true);
  const body = world.createRigidBody(desc);
  // Box racers get rounded edges so they ride over bumps instead of snagging.
  const cd = A.shape === 'capsule' ? RAPIER.ColliderDesc.capsule(A.halfHeight, A.radius)
    : RAPIER.ColliderDesc.roundCuboid(A.half[0] - 0.15, A.half[1] - 0.15, A.half[2] - 0.15, 0.15);
  cd.setMass(A.mass).setFriction(0).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0.15)
    .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(A.mass * 25);
  const col = world.createCollider(cd, body);
  colliderOwner.set(col.handle, {kind: 'racer', index: idx});
  const halfH = A.shape === 'capsule' ? A.halfHeight + A.radius : A.half[1];
  return {...r, idx, A, body, col, halfH, vary, state: 'parked', progress: 0, downUntil: 0, jumpCd: 0, yaw: 0, lane: 0,
    weave: rand(0, Math.PI * 2), weaveW: rand(0.4, 0.9), lastCp: 0, lastTrail: 0, air: false, placed: null};
});

const events = [];
const ev = (t, type, data = {}) => events.push({t: r3(t), type, ...data});

// ------------------------------------------------------------ helpers
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const tv = (v) => [v.x, v.y, v.z];
const park = (r) => {
  r.body.setTranslation({x: 0, y: -1000 - r.idx * 4, z: 0}, true);
  r.body.setLinvel({x: 0, y: 0, z: 0}, true);
  r.body.setGravityScale(0, true);
};
const place = (r, ar, x, z) => {
  const p = ar.at(x, z, r.halfH + 0.06);
  r.body.setGravityScale(1, true);
  r.body.setTranslation({x: p[0], y: p[1], z: p[2]}, true);
  r.body.setLinvel({x: 0, y: 0, z: 0}, true);
};
const progressOf = (r, ar) => {
  const p = tv(r.body.translation());
  const rel = [p[0] - ar.origin[0], p[1] - ar.origin[1], p[2] - ar.origin[2]];
  return {z: dot(rel, ar.fwd), x: rel[0], h: dot(rel, ar.up)};
};
const alive = () => racers.filter((r) => r.state !== 'out');

// ------------------------------------------------------------ main loop
const frames = {racers: [], objects: []};
const actMeta = [];
let t = 0;
let step = 0;
let leader = null;

const record = () => {
  frames.racers.push(racers.map((r) => {
    const p = r.body.translation();
    const v = r.body.linvel();
    const sp = Math.hypot(v.x, v.z);
    const code = {parked: 0, wait: 0, race: 1, down: 2, out: 3, done: 4}[r.state];
    return [r3(p.x), r3(p.y), r3(p.z), r3(r.yaw), code, r3(sp), r.air ? 1 : 0];
  }));
  frames.objects.push(objects.map((o) => {
    const p = o.body.translation();
    const q = o.body.rotation();
    return [r3(p.x), r3(p.y), r3(p.z), r4(q.x), r4(q.y), r4(q.z), r4(q.w)];
  }));
};

for (const ar of arenas) {
  const act = ar.act;
  const simDur = act.videoDuration - EXTRA;
  const s0 = t;
  const raceStart = s0 + (act.countdown ?? 0) + (act.hold ?? 0);
  world.gravity = {x: 0, y: -G * act.gravity, z: 0};
  const gEff = G * act.gravity;
  ev(s0, 'act_start', {act: ar.i});
  if (act.countdown) {
    for (let k = act.countdown; k >= 1; k--) ev(s0 + (act.countdown - k), 'countdown', {n: k});
    ev(raceStart, 'go');
  }
  // Grid: survivors in rank order (act 1: roster order), 4 per row.
  const field = alive().sort((a, b) => (a.rank ?? a.idx) - (b.rank ?? b.idx));
  const cols = Math.min(4, Math.max(2, Math.floor(ar.width / 1.7)));
  const gap = cols > 1 ? Math.min(3.5, (ar.width - 1.8) / (cols - 1)) : 0;
  field.forEach((r, k) => {
    const row = Math.floor(k / cols);
    const col = k % cols;
    r.lane = (col - (cols - 1) / 2) * gap;
    place(r, ar, r.lane, -2 - row * 2.6);
    r.state = 'wait';
    r.lastCp = 0;
    r.finished = null;
  });
  // Activate this act's boulders lazily; park everything from other acts.
  let nextBoulder = raceStart + 0;
  const actBoulders = objects.filter((o) => o.kind === 'boulder' && o.act === ar.i);
  const boulderCfg = actBoulders[0]?.cfg;
  if (boulderCfg) nextBoulder = s0 + boulderCfg.startAt;
  let finishOrder = 0;

  const stepsThisAct = Math.round(simDur * SIM_HZ);
  for (let n = 0; n < stepsThisAct; n++) {
    const lt = t - s0; // local time in act
    const racing = t >= raceStart;
    for (const o of objects) if (o.update && o.act === ar.i) o.update(lt);

    // Boulders
    if (boulderCfg && t >= nextBoulder) {
      const b = actBoulders.find((o) => !o.active);
      if (b) {
        const x = rand(-ar.width / 2 + 2, ar.width / 2 - 2);
        const p = ar.at(x, boulderCfg.spawnZ, boulderCfg.radius + 0.1);
        b.body.setGravityScale(1, true);
        b.body.setTranslation({x: p[0], y: p[1], z: p[2]}, true);
        const v = ar.fwd.map((c) => -c * boulderCfg.speed);
        b.body.setLinvel({x: rand(-0.6, 0.6), y: v[1], z: v[2]}, true);
        b.active = true;
        ev(t, 'boulder', {obj: objects.indexOf(b), pos: p.map(r3)});
      }
      nextBoulder += boulderCfg.interval;
    }
    for (const b of actBoulders) {
      if (!b.active) continue;
      const p = tv(b.body.translation());
      const z = dot([p[0] - ar.origin[0], p[1] - ar.origin[1], p[2] - ar.origin[2]], ar.fwd);
      if (z < -8 || p[1] < ar.origin[1] - 20) {
        b.body.setGravityScale(0, true);
        b.body.setTranslation({x: ar.origin[0], y: -500 - b.k * 5, z: 0}, true);
        b.body.setLinvel({x: 0, y: 0, z: 0}, true);
        b.body.setAngvel({x: 0, y: 0, z: 0}, true);
        b.active = false;
      }
    }

    // Racer control
    for (const r of racers) {
      if (r.state === 'out' || r.state === 'parked') continue;
      const pr = progressOf(r, ar);
      r.progress = pr.z;
      const pos = tv(r.body.translation());
      const ray = new RAPIER.Ray({x: pos[0], y: pos[1], z: pos[2]}, {x: 0, y: -1, z: 0});
      const hit = world.castRay(ray, r.halfH + 0.25, true, undefined, undefined, undefined, r.body);
      const grounded = !!hit;
      r.air = !grounded;
      const v = tv(r.body.linvel());

      // Fell off?
      if (pr.h < -5) {
        if (alive().length > act.minAlive) {
          r.state = 'out';
          r.outAct = ar.i;
          ev(t, 'eliminated', {racer: r.idx, reason: 'fell', pos: pos.map(r3)});
          park(r);
          continue;
        }
        // Back on in its own lane, just behind where it fell, with a short grace period.
        place(r, ar, Math.max(-ar.width / 2 + 1, Math.min(ar.width / 2 - 1, r.lane)), Math.max(0, pr.z - 1));
        r.downUntil = t + 0.8;
        r.lastKnock = t + 0.6;
        r.state = 'down';
        ev(t, 'respawn', {racer: r.idx});
        continue;
      }
      if (r.state === 'down' && t >= r.downUntil) r.state = 'race';
      if (r.state === 'wait' && racing) r.state = 'race';
      if (r.state === 'done') {
        // Coast after the finish line.
        r.body.applyImpulse({x: -v[0] * r.A.mass * 0.02, y: 0, z: -v[2] * r.A.mass * 0.02}, true);
      }
      if (r.state !== 'race') {
        if (Math.hypot(v[0], v[2]) > 0.5) r.yaw += (Math.atan2(v[0], v[2]) - r.yaw) * 0.1;
        continue;
      }

      const surf = act.surface;
      const traction = r.A.traction[surf] * (surf === 'ice' ? 1 : 1);
      const vTarget = r.A.speed * r.A.speedMult[surf] * r.vary;
      // Steering: hold lane with a gentle weave; squeeze into narrow tracks.
      const halfW = ar.width / 2 - 0.9;
      const laneX = Math.max(-halfW, Math.min(halfW, r.lane + Math.sin(lt * r.weaveW + r.weave) * 0.8));
      const vLat = Math.max(-2.5, Math.min(2.5, (laneX - pr.x) * 1.2));
      const want = [vLat, ar.fwd[1] * vTarget, ar.fwd[2] * vTarget];
      if (grounded) {
        // Velocity error in the track plane only (gravity handles the normal direction).
        const err = [want[0] - v[0], want[1] - v[1], want[2] - v[2]];
        const en = dot(err, ar.up);
        const planar = [err[0] - ar.up[0] * en, err[1] - ar.up[1] * en, err[2] - ar.up[2] * en];
        const mag = Math.hypot(...planar);
        const cap = Math.min(r.A.accel, traction * gEff * 1.6) * DT; // traction-limited Δv per step
        const k = mag > cap ? cap / mag : 1;
        r.body.applyImpulse({x: planar[0] * k * r.A.mass, y: planar[1] * k * r.A.mass, z: planar[2] * k * r.A.mass}, true);
        // Jump hurdles just ahead.
        if (r.A.jump > 0 && t >= r.jumpCd) {
          for (const o of objects) {
            if (o.kind !== 'hurdle' || o.act !== ar.i) continue;
            const ahead = o.z - pr.z;
            if (ahead > 0.6 && ahead < 1.6 && Math.abs(o.x - pr.x) < 1.6) {
              r.body.applyImpulse({x: 0, y: r.A.jump * r.A.mass * Math.sqrt(act.gravity), z: 0}, true);
              r.jumpCd = t + 0.6;
              ev(t, 'jump', {racer: r.idx});
              break;
            }
          }
        }
      }
      // Stuck against something while trying to run: step up / hop over it.
      const fwdSpeed = dot(v, ar.fwd);
      r.stuckFor = grounded && fwdSpeed < 1.0 ? (r.stuckFor ?? 0) + DT : 0;
      if (r.stuckFor > 0.35) {
        const hop = Math.max(r.A.jump, 2.2) * 0.8;
        r.body.applyImpulse({x: 0, y: hop * r.A.mass * Math.sqrt(act.gravity), z: 0}, true);
        r.stuckFor = 0;
        ev(t, 'jump', {racer: r.idx, stuck: true});
      }
      if (Math.hypot(v[0], v[2]) > 0.5) r.yaw += (Math.atan2(v[0], v[2]) - r.yaw) * 0.15;

      // Trails (dust / ice / sparks), sampled for particles.
      if (grounded && t - r.lastTrail > 0.25 && Math.hypot(v[0], v[2]) > 3) {
        r.lastTrail = t;
        ev(t, 'trail', {racer: r.idx, kind: {track: 'neon', rock: 'dust', ice: 'ice', metal: 'spark'}[surf], pos: pos.map(r3)});
      }
      // Checkpoints every 25 m.
      const cp = Math.floor(pr.z / 25);
      if (cp > r.lastCp) {
        r.lastCp = cp;
        ev(t, 'checkpoint', {racer: r.idx, cp});
      }
      // Finish line
      if (ar.finishZ && pr.z >= ar.finishZ && !r.finished) {
        finishOrder += 1;
        r.finished = {t, place: finishOrder};
        r.state = 'done';
        ev(t, 'finish', {racer: r.idx, place: finishOrder, pos: pos.map(r3)});
      }
    }

    // Boss stomp: shockwave when the foot lands.
    const boss = objects.find((o) => o.kind === 'boss' && o.act === ar.i);
    if (boss && racing) {
      const cyc = Math.floor(lt / boss.cfg.stompEvery);
      if (cyc !== boss.lastStomp && boss.phase !== undefined && boss.phase < 0.05) {
        boss.lastStomp = cyc;
        const bp = tv(boss.body.translation());
        ev(t, 'stomp', {pos: [r3(bp[0]), r3(ar.at(0, boss.z, 0)[1]), r3(bp[2])]});
        for (const r of racers) {
          if (r.state !== 'race') continue;
          const p = tv(r.body.translation());
          const d = Math.hypot(p[0] - bp[0], p[2] - bp[2]);
          if (d < boss.cfg.stompRadius) {
            const s = (1 - d / boss.cfg.stompRadius) * boss.cfg.stompPower;
            const dir = [(p[0] - bp[0]) / (d || 1), (p[2] - bp[2]) / (d || 1)];
            r.body.applyImpulse({x: dir[0] * s * r.A.mass * 0.7, y: s * r.A.mass * 0.45, z: dir[1] * s * r.A.mass * 0.4}, true);
            r.state = 'down';
            r.downUntil = t + 1.1;
            ev(t, 'knock', {racer: r.idx, by: 'boss', intensity: r3(s / r.A.stability)});
          }
        }
      }
    }

    world.step(queue);
    // Knockouts from hard contacts (not the ground).
    queue.drainContactForceEvents((e) => {
      const o1 = colliderOwner.get(e.collider1());
      const o2 = colliderOwner.get(e.collider2());
      const pairs = [[o1, o2], [o2, o1]];
      for (const [me, other] of pairs) {
        if (!me || me.kind !== 'racer' || !other || other.kind === 'track' || other.kind === 'rock' || other.kind === 'stop') continue;
        const r = racers[me.index];
        if (r.state !== 'race' && r.state !== 'down') continue;
        const accel = e.totalForceMagnitude() / r.A.mass;
        const soft = other.kind === 'racer' ? 2.5 : 1; // racers bumping each other is normal; obstacles hit harder
        const intensity = accel / (60 * r.A.stability * soft) / (SIM_HZ / 60);
        if (intensity > 1 && t >= (r.lastKnock ?? -9) + 0.6) {
          r.lastKnock = t;
          r.state = 'down';
          r.downUntil = t + Math.min(1.6, 0.6 + intensity * 0.25);
          ev(t, 'knock', {racer: r.idx, by: other.kind, intensity: r3(intensity), pos: tv(r.body.translation()).map(r3)});
        }
      }
    });

    // Lead changes (among racers in this act).
    const live = alive().filter((r) => r.state !== 'parked');
    if (racing && live.length) {
      const best = live.reduce((a, b) => (b.finished && !a.finished) || (!!b.finished === !!a.finished && (b.finished ? b.finished.place < a.finished.place : b.progress > a.progress)) ? b : a);
      if (best !== leader) {
        leader = best;
        ev(t, 'lead', {racer: best.idx});
      }
    }

    t += DT;
    step += 1;
    if (step % REC_EVERY === 0) record();
  }

  // End of act: rank and cut.
  const ranked = alive().sort((a, b) => {
    if (a.finished && b.finished) return a.finished.place - b.finished.place;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  ranked.forEach((r, k) => (r.rank = k));
  const cut = ranked.slice(act.cutTo);
  for (const r of cut) {
    r.state = 'out';
    r.outAct = ar.i;
    ev(t, 'eliminated', {racer: r.idx, reason: 'cut', rank: r.rank + 1});
  }
  if (ar.i === arenas.length - 1) {
    const w = ranked[0];
    ev(t, 'winner', {racer: w.idx, byFinishLine: !!w.finished});
  }
  ev(t, 'act_end', {act: ar.i, survivors: ranked.slice(0, act.cutTo).map((r) => r.idx)});
  actMeta.push({i: ar.i, s0: r3(s0), raceStart: r3(raceStart), s1: r3(t), ranking: ranked.map((r) => ({racer: r.idx, progress: r3(r.progress), finished: r.finished}))});
  // Park everyone between acts (survivors get re-placed next act).
  for (const r of racers) {
    if (r.state !== 'out') r.state = 'parked';
    park(r);
  }
}

// ------------------------------------------------------------ slow-mo windows + video time map
const nearestBeat = (v) => {
  let best = null;
  for (const b of beats) if (best === null || Math.abs(b - v) < Math.abs(best - v)) best = b;
  return best !== null && Math.abs(best - v) < 0.3 ? best : v;
};
let vCursor = 0;
for (const m of actMeta) {
  const act = ep.acts[m.i];
  const inAct = events.filter((e) => e.t >= m.raceStart + 0.5 && e.t <= m.s1 - WINDOW - 0.3);
  let hl = null;
  let kind = 'knockout';
  if (m.i === ep.acts.length - 1) {
    const fin = inAct.find((e) => e.type === 'finish');
    if (fin) {
      hl = fin;
      kind = 'photo_finish';
    }
  }
  if (!hl) {
    const knocks = inAct.filter((e) => e.type === 'knock' || (e.type === 'eliminated' && e.reason === 'fell'));
    hl = knocks.sort((a, b) => (b.intensity ?? 3) - (a.intensity ?? 3) || a.t - b.t)[0] ?? null;
  }
  let wS = hl ? hl.t - (kind === 'photo_finish' ? 0.5 : 0.3) : m.s0 + (m.s1 - m.s0) / 2;
  wS = Math.max(m.raceStart, Math.min(m.s1 - WINDOW, wS));
  // Snap the slow-mo start to the nearest beat (video time).
  const vStart = vCursor;
  const vS = nearestBeat(vStart + (wS - m.s0));
  wS = Math.max(m.raceStart, Math.min(m.s1 - WINDOW, m.s0 + (vS - vStart)));
  m.slow = {s: r3(wS), e: r3(wS + WINDOW), kind, event: hl ? events.indexOf(hl) : null};
  m.v0 = r3(vStart);
  m.v1 = r3(vStart + act.videoDuration);
  vCursor += act.videoDuration;
}
const videoTime = (st) => {
  const m = actMeta.find((a) => st <= a.s1 + 1e-6) ?? actMeta[actMeta.length - 1];
  const {s, e} = m.slow;
  if (st < s) return m.v0 + (st - m.s0);
  if (st <= e) return m.v0 + (s - m.s0) + (st - s) / SLOW;
  return m.v0 + (s - m.s0) + WINDOW / SLOW + (st - e);
};
events.forEach((e, i) => {
  e.vt = r3(videoTime(e.t));
  e.seed = (ep.seed * 31 + i * 7919) >>> 0;
});

// ------------------------------------------------------------ write
fs.mkdirSync(outDir, {recursive: true});
const sim = {
  episode: ep.id,
  simHz: SIM_HZ,
  recordHz: REC_HZ,
  slowFactor: SLOW,
  videoDuration: vCursor,
  acts: actMeta.map((m, i) => ({...m, title: ep.acts[i].title, name: ep.acts[i].name, sub: ep.acts[i].sub, theme: ep.acts[i].theme,
    gravity: ep.acts[i].gravity, surface: ep.acts[i].surface, cutTo: ep.acts[i].cutTo,
    arena: {origin: arenas[i].origin, fwd: arenas[i].fwd.map(r4), up: arenas[i].up.map(r4), q: arenas[i].q.map(r4), width: arenas[i].width,
      length: arenas[i].length, finishZ: arenas[i].finishZ ?? null, walls: !!arenas[i].a.walls, statics: arenas[i].statics}})),
  racers: racers.map((r) => ({idx: r.idx, id: r.id, name: r.name, archetype: r.archetype, color: r.color, halfH: r3(r.halfH),
    shape: r.A.shape, dims: r.A.shape === 'capsule' ? [r.A.radius, r.A.halfHeight] : r.A.half})),
  objects: objects.map((o) => ({id: o.id, kind: o.kind, act: o.act, dims: o.dims.map(r3)})),
  frames,
};
fs.writeFileSync(path.join(outDir, 'sim.json'), JSON.stringify(sim));
fs.writeFileSync(path.join(outDir, 'events.json'), JSON.stringify({episode: ep.id, slowFactor: SLOW, acts: sim.acts.map(({arena, ...a}) => a), events}, null, 0));

// Summary for tuning / the report.
const count = (type) => events.filter((e) => e.type === type).length;
console.log(`sim: ${(t).toFixed(2)} s simulated, ${frames.racers.length} frames @${REC_HZ}Hz, video ${vCursor}s`);
for (const m of actMeta) {
  const top = m.ranking.slice(0, 5).map((x) => `${ep.racers[x.racer].name}(${ep.racers[x.racer].archetype[0]}) ${x.progress}m${x.finished ? ' FIN' + x.finished.place : ''}`).join(', ');
  const fell = events.filter((e) => e.type === 'eliminated' && e.reason === 'fell' && e.t >= m.s0 && e.t <= m.s1).length;
  console.log(`act ${m.i + 1}: alive ${m.ranking.length} → ${ep.acts[m.i].cutTo}; fell ${fell}; slow-mo ${m.slow.kind} @${m.slow.s}s | ${top}`);
}
console.log(`events: knock ${count('knock')}, jump ${count('jump')}, eliminated ${count('eliminated')}, finish ${count('finish')}, stomp ${count('stomp')}, trail ${count('trail')}, lead ${count('lead')}`);
const w = events.find((e) => e.type === 'winner');
console.log(`winner: ${ep.racers[w.racer].name} (${ep.racers[w.racer].archetype}) ${w.byFinishLine ? 'crossed the finish line' : 'FALLBACK: led on distance, nobody finished'}`);
