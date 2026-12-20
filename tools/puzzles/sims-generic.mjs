// Generic-scene puzzle sims (Rapier, fixed timestep). Each returns {out, verify}:
//   out.generic = true; out.objects[i] describes recorded body i (shape, size, colour, look);
//   out.statics = fixed set pieces (with or without colliders); out.cams = camera presets;
//   out.grid = metre-grid wall; out.diagram = data for the WHY diagram.
// Every sim compares its result with textbook theory; verify.pass=false stops the build.
import RAPIER from '@dimforge/rapier3d-compat';

const G = 9.81;
const REC_HZ = 240;
const r5 = (v) => Math.round(v * 1e5) / 1e5;
const qZ = (a) => ({x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2)});
const rel = (a, b) => Math.abs(a - b) / Math.abs(b);
const COL = {A: '#ffd23f', B: '#2ec4b6', C: '#ff6b6b'};

function world(dt) {
  const w = new RAPIER.World({x: 0, y: -G, z: 0});
  w.timestep = dt;
  return w;
}
function recorder(bodies) {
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
}
// Run the world, recording at REC_HZ; onStep(t) after every step.
function runRec(w, bodies, dur, dt, onStep) {
  const rec = recorder(bodies);
  const every = 1 / dt / REC_HZ;
  if (Math.abs(every - Math.round(every)) > 1e-9) throw new Error(`timestep 1/${1 / dt} does not divide the ${REC_HZ} Hz recording rate`);
  rec.push();
  const steps = Math.round(dur / dt);
  for (let k = 1; k <= steps; k++) {
    w.step();
    onStep?.(k * dt, k);
    if (k % Math.round(every) === 0) rec.push();
  }
  return rec;
}
const floor = (w, friction = 0.6, rest = 0.3) =>
  w.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.5, 30).setTranslation(0, -0.5, 0).setFriction(friction).setRestitution(rest));
const ball = (w, {x, y, z = 0, r, m, rest = 0.3, fric = 0.6, ccd = false, vx = 0, restRule, fricRule}) => {
  const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setLinvel(vx, 0, 0).setCcdEnabled(ccd).setCanSleep(false));
  const c = RAPIER.ColliderDesc.ball(r).setMass(m).setRestitution(rest).setFriction(fric);
  if (restRule !== undefined) c.setRestitutionCombineRule(restRule);
  if (fricRule !== undefined) c.setFrictionCombineRule(fricRule);
  w.createCollider(c, b);
  return b;
};
// Landing time of a falling ball: the first step it gets within 6 mm of the floor, corrected back
// to the moment of contact with its own speed (a fast ball can bounce between two checks otherwise).
const landCheck = (b, r) => {
  const y = b.translation().y - r;
  const vy = b.linvel().y;
  return y <= 0.006 && vy < 0 ? -y / vy : null; // seconds to subtract
};
const out = (sim, rec, objects, extra) => ({sim, generic: true, hz: REC_HZ, frames: rec.frames[0].length / 7, bodies: rec.frames, objects, ...extra});

// ---------------------------------------------------------------- free fall: heavy vs light
export function dropPair(pz) {
  const P = pz.params;
  const dt = 1 / 2400;
  const w = world(dt);
  floor(w, 0.6, 0.35);
  const h = P.height;
  const xs = [-1, 1].map((k) => k * (P.spacing ?? 0.45));
  const bodies = P.balls.map((b, i) => ball(w, {x: xs[i], y: h + b.r, r: b.r, m: b.mass, rest: 0.35}));
  const land = bodies.map(() => null);
  const rec = runRec(w, bodies, P.duration ?? 1.6, dt, (t) => bodies.forEach((b, i) => {
    const c = land[i] === null && landCheck(b, P.balls[i].r);
    if (c !== null && c !== false) land[i] = t + c;
  }));
  const theory = Math.sqrt((2 * h) / G);
  const verify = {sim: 'drop-pair', landSim: land.map(r5), landTheory: r5(theory), masses: P.balls.map((b) => b.mass)};
  verify.pass = land.every((t) => t !== null && rel(t, theory) < 0.01) && Math.abs(land[0] - land[1]) < 1 / 60;
  return {
    out: out('drop-pair', rec, P.balls.map((b, i) => ({key: b.key, shape: 'sphere', size: [b.r], color: COL[b.key], look: b.look, tag: b.tag, trail: true})), {
      statics: [
        ...xs.map((x) => ({shape: 'tube', size: [P.tubeR ?? 0.26, h + 0.6], pos: [x, (h + 0.6) / 2, 0], material: 'glass', visualOnly: true})),
        ...xs.map((x) => ({shape: 'cylinder', size: [(P.tubeR ?? 0.26) + 0.04, 0.06], pos: [x, h + 0.63, 0], color: '#22224a', visualOnly: true})),
      ],
      grid: {pos: [0, 0, -0.6], w: 3.2, h: h + 1.0},
      cams: {wide: {pos: [0.2, h * 0.6, 5.2], target: [0, h * 0.5, 0], fov: 40}, push: {pos: [0.1, h * 0.55, 4.4]}, reveal: {pos: [0, h * 0.5, 4.6], target: [0, h * 0.45, 0], fov: 42},
        replay: {pos: [1.6, 0.35, 1.8], target: [0, 0.25, 0], fov: 40}, outro: {pos: [0, h * 0.5, 5.0], target: [0, h * 0.45, 0], fov: 42}},
      events: land.map((t, i) => ({t: r5(t), type: 'impact', key: P.balls[i].key, size: 0.5, pos: [xs[i], 0.05, 0]})),
      diagram: {kind: 'strobe', words: 0, plane: 'xy', bodies: [0, 1], from: 0, to: theory + 0.02, step: 0.08, ground: 0},
    }),
    verify,
  };
}

// ---------------------------------------------------------------- dropped vs launched sideways
export function dropLaunch(pz) {
  const P = pz.params;
  const dt = 1 / 2400;
  const w = world(dt);
  floor(w, 0.6, 0.3);
  const H = P.height;
  const r = P.r;
  const x0 = P.x0 ?? 0.1; // clear of the table edge by more than the ball radius
  const zs = [0.22, -0.22];
  const drop = ball(w, {x: x0, y: H + r, z: zs[0], r, m: 0.2});
  const shot = ball(w, {x: x0, y: H + r, z: zs[1], r, m: 0.2, vx: P.speed});
  const bodies = [drop, shot];
  w.createCollider(RAPIER.ColliderDesc.cuboid(0.6, H / 2, 0.5).setTranslation(-0.6, H / 2, 0).setFriction(0.6)); // table
  const land = [null, null];
  const xLand = [null, null];
  const rec = runRec(w, bodies, P.duration ?? 1.4, dt, (t) => bodies.forEach((b, i) => {
    const c = land[i] === null && landCheck(b, r);
    if (c !== null && c !== false) {
      land[i] = t + c;
      xLand[i] = b.translation().x;
    }
  }));
  const tTh = Math.sqrt((2 * H) / G);
  const xTh = x0 + P.speed * tTh;
  const verify = {sim: 'drop-launch', landSim: land.map(r5), landTheory: r5(tTh), rangeSim: r5(xLand[1]), rangeTheory: r5(xTh)};
  verify.pass = land.every((t) => t !== null && rel(t, tTh) < 0.01) && Math.abs(land[0] - land[1]) < 1 / 60 && rel(xLand[1], xTh) < 0.02;
  return {
    out: out('drop-launch', rec, [
      {key: P.keys?.[0] ?? 'A', shape: 'sphere', size: [r], color: COL[P.keys?.[0] ?? 'A'], tag: 'DROP', trail: true},
      {key: P.keys?.[1] ?? 'B', shape: 'sphere', size: [r], color: COL[P.keys?.[1] ?? 'B'], tag: 'LAUNCH', trail: true},
    ], {
      statics: [
        {shape: 'box', size: [1.2, H, 1.0], pos: [-0.6, H / 2, 0], color: '#5b4fc9'},
        {shape: 'box', size: [1.24, 0.04, 1.04], pos: [-0.6, H + 0.02, 0], color: '#ffffff', visualOnly: true},
      ],
      grid: {pos: [0.8, 0, -0.8], w: 4.4, h: H + 0.8},
      cams: {wide: {pos: [0.9, H * 0.75, 4.6], target: [0.6, H * 0.5, 0], fov: 42}, push: {pos: [0.8, H * 0.7, 3.9]}, reveal: {pos: [0.9, H * 0.6, 4.2], target: [0.8, H * 0.45, 0], fov: 44},
        replay: {pos: [0.4, 0.3, 2.4], target: [0.5, 0.25, 0], fov: 46}, outro: {pos: [0.9, H * 0.6, 4.4], target: [0.8, H * 0.45, 0], fov: 44}},
      events: land.map((t, i) => ({t: r5(t), type: 'impact', key: i ? 'B' : 'A', size: 0.4, pos: [xLand[i], 0.04, zs[i]]})),
      diagram: {kind: 'strobe', words: 0, plane: 'xy', bodies: [0, 1], from: 0, to: tTh + 0.01, step: 0.06, ground: 0, guides: true},
    }),
    verify,
  };
}

// ---------------------------------------------------------------- 1 m vs 4 m drop
export function dropHeights(pz) {
  const P = pz.params;
  const dt = 1 / 2400;
  const w = world(dt);
  floor(w, 0.6, 0.3);
  const xs = [-1, 1].map((k) => k * (P.spacing ?? 0.5));
  const r = P.r;
  const bodies = P.heights.map((h, i) => ball(w, {x: xs[i], y: h + r, r, m: 0.5}));
  const land = [null, null];
  const rec = runRec(w, bodies, P.duration ?? 1.8, dt, (t) => bodies.forEach((b, i) => {
    const c = land[i] === null && landCheck(b, r);
    if (c !== null && c !== false) land[i] = t + c;
  }));
  const th = P.heights.map((h) => Math.sqrt((2 * h) / G));
  const verify = {sim: 'drop-heights', landSim: land.map(r5), landTheory: th.map(r5), ratioSim: r5(land[1] / land[0]), ratioTheory: r5(th[1] / th[0])};
  verify.pass = land.every((t, i) => t !== null && rel(t, th[i]) < 0.01) && Math.abs(land[1] / land[0] - 2) < 0.03;
  const top = Math.max(...P.heights);
  return {
    out: out('drop-heights', rec, [
      {key: 'A', shape: 'sphere', size: [r], color: COL.A, tag: `${P.heights[0]} m`, trail: true},
      {key: 'B', shape: 'sphere', size: [r], color: COL.B, tag: `${P.heights[1]} m`, trail: true},
    ], {
      statics: [
        ...xs.flatMap((x, i) => [
          {shape: 'box', size: [0.05, P.heights[i] + 0.25, 0.05], pos: [x - 0.25, (P.heights[i] + 0.25) / 2, 0], color: '#e8e6ff', visualOnly: true},
          {shape: 'box', size: [0.05, P.heights[i] + 0.25, 0.05], pos: [x + 0.25, (P.heights[i] + 0.25) / 2, 0], color: '#e8e6ff', visualOnly: true},
          {shape: 'box', size: [0.6, 0.06, 0.3], pos: [x, P.heights[i] + 0.25, 0], color: '#ff6b6b', visualOnly: true},
        ]),
      ],
      grid: {pos: [0, 0, -0.5], w: 3.0, h: top + 0.8},
      cams: {wide: {pos: [0, top * 0.55, 7.2], target: [0, top * 0.5, 0], fov: 42}, push: {pos: [0, top * 0.52, 6.4]}, reveal: {pos: [0, top * 0.5, 6.8], target: [0, top * 0.48, 0], fov: 44},
        replay: {pos: [1.3, 0.5, 2.6], target: [0, 0.5, 0], fov: 46}, outro: {pos: [0, top * 0.5, 7.0], target: [0, top * 0.48, 0], fov: 44}},
      events: land.map((t, i) => ({t: r5(t), type: 'impact', key: i ? 'B' : 'A', size: 0.5, pos: [xs[i], 0.04, 0]})),
      diagram: {kind: 'strobe', words: 0, plane: 'xy', bodies: [0, 1], from: 0, to: th[1] + 0.01, step: 0.1, ground: 0, clocks: th.map(r5)},
    }),
    verify,
  };
}

// ---------------------------------------------------------------- stacked ball bounce
// Physics engines get simultaneous contacts wrong: touching balls give ~1.2x. Real stacks have a
// tiny gap, so the collisions happen in sequence; we keep a gap and a fine step and check the
// result against the 2-collision theory (and the measured ~3x of real demos).
export function stackBounce(pz) {
  const P = pz.params;
  const dt = 1 / 4800;
  const w = world(dt);
  const MAX = RAPIER.CoefficientCombineRule.Max;
  const MIN = RAPIER.CoefficientCombineRule.Min;
  w.createCollider(RAPIER.ColliderDesc.cuboid(15, 0.5, 15).setTranslation(-15, -0.5, 0).setRestitution(P.eFloor).setRestitutionCombineRule(MAX).setFriction(0));
  w.createCollider(RAPIER.ColliderDesc.cuboid(15, 0.5, 15).setTranslation(15, -0.5, 0).setRestitution(P.eSmallFloor).setRestitutionCombineRule(MAX).setFriction(0));
  const {M, R, m, r, h, gap} = P;
  const xs = [-1, 1].map((k) => k * (P.spacing ?? 0.45)); // stacked pair | same small ball alone
  const big = ball(w, {x: xs[0], y: h + R, r: R, m: M, rest: P.eBalls, restRule: MIN, fric: 0, ccd: true});
  const small = ball(w, {x: xs[0], y: h + 2 * R + gap + r, r, m, rest: P.eBalls, restRule: MIN, fric: 0, ccd: true});
  // reference: the same small ball dropped alone (its own floor bounciness)
  const alone = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(xs[1], h + 2 * R + gap + r, 0).setCanSleep(false));
  w.createCollider(RAPIER.ColliderDesc.ball(r).setMass(m).setRestitution(0).setRestitutionCombineRule(MIN).setFriction(0), alone);
  const bodies = [big, small, alone];
  let topSmall = 0;
  let topAlone = 0;
  let bounced = false;
  let hit = null;
  const rec = runRec(w, bodies, P.duration ?? 2.6, dt, (t) => {
    const ys = small.translation().y - r;
    if (small.linvel().y > 0) bounced = true;
    if (bounced && small.linvel().y > 0 && hit === null) hit = t;
    if (bounced) topSmall = Math.max(topSmall, ys);
    if (alone.linvel().y > 0) topAlone = Math.max(topAlone, alone.translation().y - r);
  });
  // theory: big ball rebounds from the floor (e1), then meets the falling small ball (e2)
  const vb = Math.sqrt(2 * G * h);
  let vB = P.eFloor * vb;
  let vS = -vb;
  let cb = R;
  let cs = 2 * R + gap + r;
  const d = 1e-6;
  while (cs - cb > R + r) {
    cb += vB * d - 0.5 * G * d * d;
    vB -= G * d;
    cs += vS * d - 0.5 * G * d * d;
    vS -= G * d;
  }
  const vS2 = (m * vS + M * vB + P.eBalls * M * (vB - vS)) / (M + m);
  const hTheory = cs - r + (vS2 * vS2) / (2 * G);
  const start = h + 2 * R + gap; // small ball's bottom at release
  const verify = {sim: 'stack-bounce', bounceSim: r5(topSmall), bounceTheory: r5(hTheory), ratioSim: r5(topSmall / start), ratioTheory: r5(hTheory / start), aloneRatio: r5(topAlone / start), measuredDemo: 'Howard CC JRIP 2023: 1 m drop -> about 3 m (3x)'};
  verify.pass = rel(topSmall, hTheory) < 0.02 && topSmall / start > (P.claimAtLeast ?? 2.5) && topSmall / start < 4.2;
  const hmax = Math.max(topSmall + 0.4, start + 0.6);
  return {
    out: out('stack-bounce', rec, [
      {key: 'BIG', shape: 'sphere', size: [R], color: '#ff8a3d', look: 'basketball', trail: false},
      {key: 'A', shape: 'sphere', size: [r], color: COL.A, look: 'tennis', trail: true},
      {key: 'B', shape: 'sphere', size: [r], color: COL.A, look: 'tennis', trail: true, tag: 'ALONE'},
    ], {
      statics: [
        {shape: 'box', size: [0.02, start, 0.02], pos: [xs[0] - 0.35, start / 2, 0], color: '#ffffff', visualOnly: true},
        {shape: 'box', size: [0.3, 0.012, 0.02], pos: [xs[0] - 0.2, start, 0], color: '#ffffff', visualOnly: true},
      ],
      marks: [{y: start, label: 'START'}],
      grid: {pos: [0, 0, -0.5], w: 3.0, h: hmax},
      cams: {wide: {pos: [0, hmax * 0.45, hmax * 1.45 + 1.2], target: [0, hmax * 0.42, 0], fov: 42}, push: {pos: [0, 0.7, 2.6]}, reveal: {pos: [0, hmax * 0.45, hmax * 1.45 + 1.0], target: [0, hmax * 0.43, 0], fov: 44},
        replay: {pos: [0.9, 0.35, 1.3], target: [xs[0], 0.35, 0], fov: 44}, outro: {pos: [0, hmax * 0.45, hmax * 1.45 + 1.0], target: [0, hmax * 0.43, 0], fov: 44}},
      events: [{t: r5(hit ?? 0.45), type: 'impact', key: 'BIG', size: 0.8, pos: [xs[0], 0.05, 0]}],
      diagram: {kind: 'bars', words: 2, bars: [{label: 'ALONE', value: r5(topAlone / start), color: COL.A}, {label: 'STACKED', value: r5(topSmall / start), color: '#ff3c78'}], ref: 1},
    }),
    verify,
  };
}

// ---------------------------------------------------------------- tilting ramp: tip or slide?
// Rapier quirk (tested): a block on a slowly ROTATING kinematic board never tips, even when held
// past the tipping angle. So we simulate in the board's own frame: the board stays still and the
// gravity vector turns instead — the same physics (the turning board's extra forces are < 0.1% of g
// at 5°/s). Poses are rotated back into the world frame for rendering.
export function tiltRamp(pz) {
  const P = pz.params;
  const dt = 1 / 1200;
  const w = world(dt);
  const L = P.boardLength;
  const hinge = {x: -L / 2, y: 0.3};
  const T = 0.04;
  const rate = (P.rateDeg * Math.PI) / 180;
  const maxAng = (P.maxDeg * Math.PI) / 180;
  // board frame: x along the board from the hinge, y = board normal; board top surface at y = 0
  w.createCollider(RAPIER.ColliderDesc.cuboid(L / 2, T / 2, 0.45).setTranslation(L / 2, -T / 2, 0).setFriction(P.mu).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min));
  w.createCollider(RAPIER.ColliderDesc.cuboid(0.03, 0.06, 0.45).setTranslation(-0.03, 0.06, 0).setFriction(P.mu)); // stop at the hinge end
  const blocks = P.blocks.map((b) => {
    const body = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(b.s, b.h / 2, b.z ?? 0).setCanSleep(false));
    w.createCollider(RAPIER.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setDensity(500).setFriction(P.mu).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min), body);
    return body;
  });
  const start = blocks.map((b) => ({...b.translation()}));
  const tip = blocks.map(() => null);
  const slide = blocks.map(() => null);
  const n = blocks.length + 1;
  const frames = [...Array(n)].map(() => []);
  const angleAt = (t) => Math.min(maxAng, rate * t);
  const push = (t) => {
    const a = angleAt(t);
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const qa = qZ(a);
    const toWorld = (x, y, z, q) => {
      // q_world = qa * q
      const qw = {x: qa.w * q.x + qa.x * q.w + qa.y * q.z - qa.z * q.y, y: qa.w * q.y - qa.x * q.z + qa.y * q.w + qa.z * q.x, z: qa.w * q.z + qa.x * q.y - qa.y * q.x + qa.z * q.w, w: qa.w * q.w - qa.x * q.x - qa.y * q.y - qa.z * q.z};
      return [hinge.x + x * c - y * sn, hinge.y + x * sn + y * c, z, qw.x, qw.y, qw.z, qw.w].map(r5);
    };
    frames[0].push(...toWorld(L / 2, -T / 2, 0, {x: 0, y: 0, z: 0, w: 1}));
    blocks.forEach((b, i) => {
      const p = b.translation();
      frames[i + 1].push(...toWorld(p.x, p.y, p.z, b.rotation()));
    });
  };
  const every = Math.round(1 / dt / REC_HZ); // 1/1200 s step → exactly 5 steps per frame
  push(0);
  for (let k = 1; k <= Math.round(P.duration / dt); k++) {
    const t = k * dt;
    const a = angleAt(t);
    w.gravity = {x: -G * Math.sin(a), y: -G * Math.cos(a), z: 0};
    w.step();
    const deg = (a * 180) / Math.PI;
    blocks.forEach((b, i) => {
      const q = b.rotation();
      const tilt = (2 * Math.atan2(q.z, q.w) * 180) / Math.PI; // relative to the board
      if (tip[i] === null && Math.abs(tilt) > 0.5) tip[i] = {t, deg};
      const p = b.translation();
      if (slide[i] === null && tip[i] === null && Math.hypot(p.x - start[i].x, p.y - start[i].y) > 0.003) slide[i] = {t, deg};
    });
    if (k % every === 0) push(t);
  }
  const theoryTip = P.blocks.map((b) => (Math.atan(b.w / b.h) * 180) / Math.PI);
  const theorySlide = (Math.atan(P.mu) * 180) / Math.PI;
  const theoryFirst = theoryTip.map((tt) => (tt < theorySlide ? {what: 'tip', deg: r5(tt)} : {what: 'slide', deg: r5(theorySlide)}));
  const simFirst = blocks.map((_, i) => (tip[i] && (!slide[i] || tip[i].t <= slide[i].t) ? {what: 'tip', deg: tip[i].deg} : slide[i] ? {what: 'slide', deg: slide[i].deg} : null));
  const verify = {sim: 'tilt-ramp', method: 'board frame, turning gravity (rotation forces < 0.1% g)', theoryFirst, simFirst: simFirst.map((x) => x && {what: x.what, deg: r5(x.deg)})};
  // Motion starts from rest, so in the moving run it shows up a little after the threshold (lag grows
  // with tilt speed). The angles themselves are checked with still-board bracket tests: 0.6° below
  // the theory angle nothing moves; 0.6° above, the block tips / slides.
  const bracket = P.blocks.map((b, i) => {
    const th = theoryFirst[i].deg;
    const moved = (deg) => {
      const w2 = world(1 / 1200);
      const a = (deg * Math.PI) / 180;
      w2.gravity = {x: -G * Math.sin(a), y: -G * Math.cos(a), z: 0};
      w2.createCollider(RAPIER.ColliderDesc.cuboid(L / 2, T / 2, 0.45).setTranslation(L / 2, -T / 2, 0).setFriction(P.mu).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min));
      const body = w2.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(b.s, b.h / 2, 0).setCanSleep(false));
      w2.createCollider(RAPIER.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setDensity(500).setFriction(P.mu).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min), body);
      for (let k = 0; k < 1500; k++) w2.step();
      const q = body.rotation();
      const p = body.translation();
      return Math.abs((2 * Math.atan2(q.z, q.w) * 180) / Math.PI) > 2 || Math.hypot(p.x - b.s, p.y - b.h / 2) > 0.01;
    };
    return {below: moved(th - 0.6), above: moved(th + 0.6)};
  });
  verify.bracket = bracket;
  verify.pass = simFirst.every((x, i) => x && x.what === theoryFirst[i].what && x.deg - theoryFirst[i].deg > -0.3 && x.deg - theoryFirst[i].deg < 2.0) && bracket.every((b) => !b.below && b.above);
  const recFrames = frames;
  const events = simFirst.map((x, i) => x && {t: r5(x.what === 'tip' ? tip[i].t : slide[i].t), type: x.what, key: P.blocks[i].key, size: 0.4, pos: [0, 0.1, 0]}).filter(Boolean);
  return {
    out: {
      sim: 'tilt-ramp', generic: true, hz: REC_HZ, frames: recFrames[0].length / 7, bodies: recFrames,
      objects: [{key: 'BOARD', shape: 'box', size: [L, T, 0.9], color: '#efeaff', look: 'board', noSize: true}, ...P.blocks.map((b) => ({key: b.key, shape: 'box', size: [b.w, b.h, b.d], color: COL[b.key], trail: true}))],
      statics: [
        {shape: 'box', size: [0.12, 0.3, 0.9], pos: [hinge.x, 0.15, 0], color: '#5b4fc9'},
        {shape: 'cylinder', size: [0.035, 0.95], pos: [hinge.x, hinge.y, 0], rot: [Math.PI / 2, 0, 0], color: '#ffd23f', visualOnly: true},
      ],
      grid: {pos: [0, 0, -0.8], w: L + 1.6, h: 1.8},
      cams: {wide: {pos: [0.2, 0.9, 3.4], target: [0, 0.5, 0], fov: 44}, push: {pos: [0.15, 0.85, 3.0]}, reveal: {pos: [0.1, 0.9, 3.2], target: [0, 0.55, 0], fov: 44},
        replay: {pos: [-0.25, 0.75, 1.7], target: [-0.3, 0.55, 0], fov: 44}, outro: {pos: [0.1, 0.9, 3.4], target: [0, 0.55, 0], fov: 44}},
      events,
      angleGauge: {hinge: [hinge.x, hinge.y], rateDeg: P.rateDeg, maxDeg: P.maxDeg},
      diagram: {kind: 'tip-slide', words: 0, blocks: P.blocks.map((b) => ({w: b.w, h: b.h, color: COL[b.key]})), tipDeg: theoryTip.map(r5), slideDeg: r5(theorySlide)},
    },
    verify,
  };
}

// ---------------------------------------------------------------- loop-the-loop: minimum height
function loopPath(P, startCentreY) {
  // 2D path (x, y) of the TRACK SURFACE: straight 40° ramp → fillet → flat → loop (φ 0..300°)
  const R = P.R;
  const pts = [];
  const a = ((P.rampDeg ?? 40) * Math.PI) / 180;
  const rho = 0.25;
  const topY = startCentreY - P.r; // surface height under the ball at the start (approx.)
  const rampTop = topY + 0.05;
  // fillet centre at (xf, rho); line through the fillet tangent point with slope -tan a
  const xf = -0.9;
  const tx = xf - rho * Math.sin(a);
  const ty = rho - rho * Math.cos(a);
  const len = (rampTop - ty) / Math.sin(a);
  const x0 = tx - len * Math.cos(a);
  for (let i = 0; i <= 60; i++) {
    const u = i / 60;
    pts.push([x0 + (tx - x0) * u, rampTop + (ty - rampTop) * u]);
  }
  for (let i = 1; i <= 20; i++) {
    const ang = -Math.PI / 2 - a + (a * i) / 20;
    pts.push([xf + rho * Math.cos(ang), rho + rho * Math.sin(ang)]);
  }
  for (let i = 1; i <= 30; i++) pts.push([xf + ((0 - xf) * i) / 30, 0]);
  const loopStart = pts.length - 1;
  for (let i = 1; i <= 200; i++) {
    const ph = ((300 * Math.PI) / 180) * (i / 200);
    pts.push([R * Math.sin(ph), R - R * Math.cos(ph)]);
  }
  return {pts, loopStart};
}
export function loopHeights(pz) {
  const P = pz.params;
  const dt = 1 / 2400;
  const w = world(dt);
  floor(w, 0.8, 0.2);
  const {R, r} = P;
  const half = 0.06;
  const zs = [-1, 0, 1].map((k) => k * (P.laneGap ?? 0.7));
  const tracks = P.startCentres.map((yc, i) => {
    const {pts, loopStart} = loopPath(P, yc);
    const z = zs[i];
    // ribbon, winding so normals point to the ball's side (left of travel)
    const v = [];
    const idx = [];
    pts.forEach(([x, y]) => v.push(x, y, z - half, x, y, z + half));
    for (let k = 0; k < pts.length - 1; k++) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
    w.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array(idx), RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(1.0));
    // catch tray for balls that complete the loop (above the entry flat; entering balls pass under)
    w.createCollider(RAPIER.ColliderDesc.cuboid(0.28, 0.01, half + 0.02).setTranslation(-0.62, 0.15, z).setFriction(1));
    return {pts, loopStart, z, yc};
  });
  const bodies = tracks.map((tr) => {
    const [x0, y0] = tr.pts[2];
    const [x1, y1] = tr.pts[3];
    const l = Math.hypot(x1 - x0, y1 - y0);
    const nx = -(y1 - y0) / l;
    const ny = (x1 - x0) / l;
    const m = 0.1;
    const I = 0.4 * m * r * r;
    const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x0 + nx * (r + 0.0005), y0 + ny * (r + 0.0005), tr.z).setAdditionalMassProperties(m, {x: 0, y: 0, z: 0}, {x: I, y: I, z: I}, {x: 0, y: 0, z: 0, w: 1}).setCanSleep(false));
    w.createCollider(RAPIER.ColliderDesc.ball(r).setDensity(0).setFriction(1.0).setRestitution(0), b);
    tr.startCentre = y0 + ny * r;
    return b;
  });
  const phiMax = bodies.map(() => 0);
  const fell = bodies.map(() => null);
  const rec = runRec(w, bodies, P.duration ?? 4, dt, (t) => bodies.forEach((b, i) => {
    const p = b.translation();
    const dx = p.x;
    const dy = p.y - R;
    const dist = Math.hypot(dx, dy);
    const inLoop = p.x > -R - 0.05 && p.y > 0.05 && dist > R * 0.3;
    if (inLoop && fell[i] === null) {
      let ph = Math.atan2(dx, -dy); // 0 at bottom, increasing counter-clockwise (up the right side)
      if (ph < 0) ph += 2 * Math.PI;
      if (dist > R - r - 0.012 && ph > phiMax[i] - 0.3 && ph < phiMax[i] + 0.5) phiMax[i] = Math.max(phiMax[i], ph);
      if (dist < R - r - 0.02 && phiMax[i] > Math.PI / 2) fell[i] = {t, deg: (phiMax[i] * 180) / Math.PI};
    }
  }));
  // theory (rolling ball): needs v_top² ≥ g(R − r) at the top; (7/10)v² = gΔh
  const needCentre = 2 * R - r + 0.7 * (R - r);
  const theoryMakes = tracks.map((tr) => tr.startCentre >= needCentre);
  const simMakes = phiMax.map((ph, i) => fell[i] === null && ph > (250 * Math.PI) / 180);
  const verify = {sim: 'loop-heights', needCentreHeight: r5(needCentre), startCentres: tracks.map((t) => r5(t.startCentre)), theoryMakes, simMakes, maxAngleDeg: phiMax.map((p) => r5((p * 180) / Math.PI))};
  verify.pass = simMakes.every((v, i) => v === theoryMakes[i]);
  return {
    out: out('loop-heights', rec, P.startCentres.map((_, i) => ({key: 'ABC'[i], shape: 'sphere', size: [r], color: COL['ABC'[i]], trail: true})), {
      tracks: tracks.map((tr, i) => ({key: 'ABC'[i], color: COL['ABC'[i]], z: tr.z, half, pts: tr.pts.map(([x, y]) => [r5(x), r5(y)])})),
      statics: tracks.map((tr) => ({shape: 'box', size: [0.56, 0.02, 2 * half + 0.04], pos: [-0.62, 0.15, tr.z], color: '#ffffff'})),
      marks: [{y: 2 * R, label: 'LOOP TOP'}],
      grid: {pos: [-0.5, 0, -1.3], w: 4.4, h: 1.6},
      cams: {wide: {pos: [1.6, 1.5, 3.4], target: [-0.4, 0.45, 0], fov: 46}, push: {pos: [1.4, 1.35, 3.0]}, reveal: {pos: [1.5, 1.4, 3.1], target: [-0.3, 0.45, 0], fov: 46},
        replay: {pos: [0.3, 0.55, 0.9 + (P.laneGap ?? 0.7)], target: [0, 0.4, P.laneGap ?? 0.7], fov: 50}, outro: {pos: [1.6, 1.45, 3.3], target: [-0.3, 0.45, 0], fov: 46}},
      events: fell.map((f, i) => f && {t: r5(f.t), type: 'fall', key: 'ABC'[i], size: 0.3, pos: [0, 0.05, tracks[i].z]}).filter(Boolean),
      diagram: {kind: 'bars', words: 0, bars: tracks.map((tr, i) => ({label: '', value: r5(tr.startCentre), color: COL['ABC'[i]]})), line: r5(needCentre)},
    }),
    verify,
  };
}

// ---------------------------------------------------------------- harmonic block stack
function stackRun(P, k, record) {
  const dt = 1 / 4800;
  const w = world(dt);
  w.numSolverIterations = 16;
  const tableH = P.tableH;
  w.createCollider(RAPIER.ColliderDesc.cuboid(1, tableH / 2, 0.4).setTranslation(-1, tableH / 2, 0).setFriction(0.6));
  floor(w, 0.6, 0.1);
  const n = P.blocks;
  const L = P.L;
  const h = P.h;
  // block i (1 = top) sticks out k·L/(2i) beyond the block below; bottom block beyond the table
  const rightEdge = [];
  let acc = 0;
  for (let i = n; i >= 1; i--) {
    acc += (k * L) / (2 * i);
    rightEdge[i] = acc;
  }
  const targets = [];
  for (let i = n; i >= 1; i--) targets.push({i, x: rightEdge[i] - L / 2, y: tableH + (n - i) * h + h / 2});
  const bodies = targets.map((tg) => w.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(tg.x, tg.y + 3.0, 0)));
  // each block is lowered onto the stack by a "hand" (kinematic), then let go
  const handles = bodies.map((b, j) => {
    w.createCollider(RAPIER.ColliderDesc.cuboid(L / 2, h / 2, P.d / 2).setDensity(600).setFriction(0.6), b);
    return {b, j, released: false};
  });
  const T0 = 0.3;
  const per = P.placeEvery;
  const lowerT = 0.4;
  const rec = record ? recorder(bodies) : null;
  const every = Math.round(1 / dt / REC_HZ);
  rec?.push();
  const dur = T0 + per * n + P.hold;
  const events = [];
  for (let s = 1; s <= Math.round(dur / dt); s++) {
    const t = s * dt;
    handles.forEach((hd) => {
      const tg = targets[hd.j];
      const t1 = T0 + per * hd.j;
      if (hd.released) return;
      if (t < t1) hd.b.setNextKinematicTranslation({x: tg.x, y: tg.y + 3.0, z: 0});
      else if (t < t1 + lowerT) {
        const u = (t - t1) / lowerT;
        const e = 1 - (1 - u) * (1 - u);
        hd.b.setNextKinematicTranslation({x: tg.x, y: tg.y + 0.003 + (1 - e) * 0.7, z: 0});
      } else {
        hd.b.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
        hd.released = true;
        events.push({t, type: 'place', index: hd.j, size: 0.3, pos: [tg.x, tg.y - h / 2, 0]});
      }
    });
    w.step();
    if (rec && s % every === 0) rec.push();
  }
  const final = bodies.map((b) => ({...b.translation()}));
  const drift = Math.max(...final.map((p, j) => Math.hypot(p.x - targets[j].x, p.y - targets[j].y)));
  const top = final[final.length - 1];
  const topLeftEdge = top.x - L / 2;
  const maxRot = Math.max(...bodies.map((b) => Math.abs((2 * Math.atan2(b.rotation().z, b.rotation().w) * 180) / Math.PI)));
  // contact softness lets a real-looking stack settle by a few mm; "stood" = no collapse
  return {rec, targets, drift, maxRot, topLeftEdge, events, stood: drift < 0.015 && maxRot < 3};
}
export function harmonicStack(pz) {
  const P = pz.params;
  const main = stackRun(P, P.fraction, true);
  const over = stackRun(P, P.overFraction ?? 1.1, false);
  const H = 0.5 * [...Array(P.blocks)].reduce((s, _, i) => s + 1 / (i + 1), 0); // ideal overhang in block lengths
  const verify = {sim: 'harmonic-stack', fraction: P.fraction, overhangBlocks: r5((P.fraction * H)), topLeftEdgePastTable: r5(main.topLeftEdge), stood: main.stood, drift: r5(main.drift), maxRotDeg: r5(main.maxRot), overLimitDrift: r5(over.drift), overLimitFraction: P.overFraction ?? 1.1, overLimitStood: over.stood};
  // theory: stable below the harmonic limit, collapses above it; top block fully past the edge
  verify.pass = main.stood && main.topLeftEdge > 0 && !over.stood;
  const n = P.blocks;
  const colors = ['#ffd23f', '#2ec4b6', '#ff6b6b', '#b388ff', '#7bd389', '#ff9f1c'];
  return {
    out: out('harmonic-stack', main.rec, main.targets.map((tg, j) => ({key: `S${j}`, shape: 'box', size: [P.L, P.h, P.d], color: colors[j % colors.length], look: 'block'})), {
      statics: [
        {shape: 'box', size: [2, P.tableH, 0.8], pos: [-1, P.tableH / 2, 0], color: '#5b4fc9'},
        {shape: 'box', size: [0.004, P.tableH + n * P.h + 0.3, 0.004], pos: [0, (P.tableH + n * P.h + 0.3) / 2, 0.11], color: '#ff3c78', visualOnly: true, glow: true},
      ],
      grid: {pos: [0, 0, -0.6], w: 2.6, h: 1.6},
      cams: {wide: {pos: [0.4, 1.25, 2.2], target: [0.05, 1.0, 0], fov: 40}, push: {pos: [0.35, 1.2, 1.9]}, reveal: {pos: [0.35, 1.2, 1.95], target: [0.05, 1.05, 0], fov: 40},
        replay: {pos: [0.55, 0.95, 0.8], target: [0.2, 1.15, 0], fov: 46}, outro: {pos: [0.4, 1.2, 2.1], target: [0.05, 1.05, 0], fov: 40}},
      events: main.events.map((e) => ({...e, t: r5(e.t), type: 'impact', size: 0.25})),
      diagram: {kind: 'harmonic', words: 0, blocks: n, fraction: P.fraction},
    }),
    verify,
  };
}

// ---------------------------------------------------------------- sliding off an ice dome
// Exact equation of motion, not Rapier: tested, Rapier's contact solver loses ~7% of the energy on a
// frictionless curved slide, which would make the ball leave too late. On the dome the ball's centre
// moves on a circle (radius ρ = R + r): θ'' = (g/ρ)·sin θ, normal force N = m(g cos θ − ρθ'²).
// When N reaches 0 it flies as a projectile; on the floor it slides to a stop. RK4, 1/4800 s.
export function domeSlide(pz) {
  const P = pz.params;
  const dt = 1 / 4800;
  const R = P.R;
  const r = P.r;
  const rho = R + r;
  const every = 1 / dt / REC_HZ;
  let th = 0;
  let om = P.nudge / rho;
  let phase = 'dome';
  let x = 0;
  let y = rho;
  let vx = 0;
  let vy = 0;
  let off = null;
  let land = null;
  const fr = [];
  const push = () => fr.push(r5(x), r5(y), 0, 0, 0, 0, 1);
  push();
  const acc = (t) => (G / rho) * Math.sin(t);
  const steps = Math.round((P.duration ?? 3) / dt);
  for (let k = 1; k <= steps; k++) {
    const t = k * dt;
    if (phase === 'dome') {
      // RK4 on (θ, ω)
      const k1t = om;
      const k1o = acc(th);
      const k2t = om + 0.5 * dt * k1o;
      const k2o = acc(th + 0.5 * dt * k1t);
      const k3t = om + 0.5 * dt * k2o;
      const k3o = acc(th + 0.5 * dt * k2t);
      const k4t = om + dt * k3o;
      const k4o = acc(th + dt * k3t);
      th += (dt / 6) * (k1t + 2 * k2t + 2 * k3t + k4t);
      om += (dt / 6) * (k1o + 2 * k2o + 2 * k3o + k4o);
      x = rho * Math.sin(th);
      y = rho * Math.cos(th);
      if (G * Math.cos(th) - rho * om * om <= 0) {
        phase = 'air';
        off = {t, deg: (th * 180) / Math.PI, x, y};
        vx = rho * om * Math.cos(th);
        vy = -rho * om * Math.sin(th);
      }
    } else if (phase === 'air') {
      x += vx * dt;
      y += vy * dt - 0.5 * G * dt * dt;
      vy -= G * dt;
      if (y <= r) {
        y = r;
        phase = 'floor';
        land = {t, x};
      }
    } else {
      vx = Math.max(0, vx - 0.3 * G * dt);
      x += vx * dt;
    }
    if (k % every === 0) push();
  }
  const theoryDeg = (Math.acos((2 + (P.nudge * P.nudge) / (G * rho)) / 3) * 180) / Math.PI;
  const verify = {sim: 'dome-slide', method: 'exact equation of motion (RK4); Rapier contact loses ~7% energy here', liftOffDegSim: off && r5(off.deg), liftOffDegTheory: r5(theoryDeg), heightFraction: off && r5(off.y / rho)};
  verify.pass = !!off && Math.abs(off.deg - theoryDeg) < 0.3;
  return {
    out: {
      sim: 'dome-slide', generic: true, hz: REC_HZ, frames: fr.length / 7, bodies: [fr],
      objects: [{key: 'A', shape: 'sphere', size: [r], color: '#ff6b6b', look: 'glossy', trail: true}],
      statics: [{shape: 'hemisphere', size: [R], pos: [0, 0, 0], color: '#bfe9ff', material: 'ice'}],
      marks: [{y: rho * (2 / 3), label: '2/3'}],
      grid: {pos: [0, 0, -R - 0.6], w: R * 4.4, h: R * 1.8},
      cams: {wide: {pos: [R * 0.3, R * 0.9, R * 3.2], target: [R * 0.3, R * 0.6, 0], fov: 44}, push: {pos: [R * 0.3, R * 0.88, R * 2.8]}, reveal: {pos: [R * 0.5, R * 0.8, R * 2.9], target: [R * 0.5, R * 0.6, 0], fov: 46},
        replay: {pos: [R * 1.6, R * 0.95, R * 1.4], target: [R * 0.7, R * 0.75, 0], fov: 46}, outro: {pos: [R * 0.4, R * 0.85, R * 3.0], target: [R * 0.5, R * 0.6, 0], fov: 46}},
      events: [off && {t: r5(off.t), type: 'liftoff', key: 'A', size: 0.3, pos: [off.x, off.y, 0]}, land && {t: r5(land.t), type: 'impact', key: 'A', size: 0.35, pos: [land.x, 0.04, 0]}].filter(Boolean),
      diagram: {kind: 'dome', words: 1, deg: off ? r5(off.deg) : r5(theoryDeg), theoryDeg: r5(theoryDeg)},
    },
    verify,
  };
}

// ---------------------------------------------------------------- loop cart: a rider on a loop track
// A cart (+ rider, one rigid body, total mass m) runs down a ramp into a vertical loop. No rail lock:
// the track can only push. Exact 1-D equation of motion along the centre-of-mass path, then free flight
// (ballistic, spin kept) once the track would have to pull, then landing back on the track.
// Theory (point mass, frictionless): needs a start height of the centre of mass ≥ 2.5 × loop COM radius
// above the loop bottom; below that it leaves where cos φ = (2 − 2h/Rc)/3 (φ from the bottom).
export function loopCart(pz) {
  const P = pz.params;
  const dt = 1 / 4800;
  const every = 1 / dt / REC_HZ;
  const R = P.R; // track radius (surface)
  const c = P.comH; // centre of mass height above the track surface
  const Rc = R - c; // COM radius inside the loop
  const m = P.massCart + P.massRider; // rider included (frictionless: mass cancels, kept for honesty)
  const a = ((P.rampDeg ?? 40) * Math.PI) / 180;
  const rf = P.fillet ?? 4;
  const flat = P.flat ?? 4;
  const Hs = P.startSurface; // start: track surface height under the cart
  const dz = P.helix ?? 2.6; // the loop's exit is offset sideways (real loops are a slight helix)
  // ---- track surface polyline (x, y) + COM path (offset c along the inner normal), with arc length
  const surf = [];
  const xf = -flat; // fillet ends at (xf, 0)
  const fcx = xf;
  const fcy = rf; // fillet centre
  const tx = fcx - rf * Math.sin(a);
  const ty = fcy - rf * Math.cos(a);
  const rampLen = (Hs - ty) / Math.sin(a);
  const x0 = tx - rampLen * Math.cos(a);
  const N1 = 200;
  for (let i = 0; i <= N1; i++) {
    const u = i / N1;
    surf.push({x: x0 + (tx - x0) * u, y: Hs + (ty - Hs) * u, nx: Math.sin(a), ny: Math.cos(a), seg: 'ramp'});
  }
  for (let i = 1; i <= 60; i++) {
    const ang = a * (1 - i / 60); // angle of the normal from vertical
    surf.push({x: fcx - rf * Math.sin(ang), y: fcy - rf * Math.cos(ang), nx: Math.sin(ang), ny: Math.cos(ang), seg: 'fillet'});
  }
  for (let i = 1; i <= 40; i++) surf.push({x: xf + (0 - xf) * (i / 40), y: 0, nx: 0, ny: 1, seg: 'flat'});
  const loopFrom = surf.length - 1;
  // COM path of the approach (offset along the normal)
  const path = surf.map((q) => ({x: q.x + q.nx * c, y: q.y + q.ny * c}));
  const sArr = [0];
  for (let i = 1; i < path.length; i++) sArr.push(sArr[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
  const sLoop = sArr[sArr.length - 1];
  const yStart = path[0].y; // COM start height
  const yBottom = c; // COM height at the loop bottom
  const hRel = yStart - yBottom;
  const poseOnPath = (sv) => {
    let i = 1;
    while (i < sArr.length - 1 && sArr[i] < sv) i++;
    const u = Math.max(0, Math.min(1, (sv - sArr[i - 1]) / (sArr[i] - sArr[i - 1])));
    const x = path[i - 1].x + (path[i].x - path[i - 1].x) * u;
    const y = path[i - 1].y + (path[i].y - path[i - 1].y) * u;
    const th = Math.atan2(path[i].y - path[i - 1].y, path[i].x - path[i - 1].x);
    return {x, y, th};
  };
  // ---- simulate
  const fr = [];
  let phase = 'approach';
  let sPos = P.startS ?? 0.002; // released from rest a few mm down the ramp (exactly at the top it would never start)
  let vAlong = P.startSpeed ?? 0;
  let x = 0, y = 0, z = 0, th = 0;
  let phi = 0, om = 0; // on the loop: angle from the bottom, angular speed
  let vx = 0, vy = 0, vz = 0, spin = 0;
  let leave = null, land = null, exitT = null, entryT = null;
  const vzLoop = (w) => (-dz / (2 * Math.PI)) * w * 1; // helix: z per radian
  const push = () => {
    const q = qZ(th);
    fr.push(r5(x), r5(y), r5(z), r5(q.x), r5(q.y), r5(q.z), r5(q.w));
  };
  // initial pose
  {
    const p0 = poseOnPath(sPos);
    x = p0.x; y = p0.y; th = p0.th;
  }
  push();
  const steps = Math.round((P.duration ?? 4) / dt);
  const acc = (f) => -(G / Rc) * Math.sin(f);
  for (let k = 1; k <= steps; k++) {
    const t = k * dt;
    if (phase === 'approach') {
      // energy: v² = v0² + 2 g (yStart − y)  (exact for a frictionless track)
      sPos += vAlong * dt;
      const p0 = poseOnPath(sPos);
      vAlong = Math.sqrt(Math.max(0, (P.startSpeed ?? 0) ** 2 + 2 * G * (yStart - p0.y)));
      x = p0.x; y = p0.y; th = p0.th; z = 0;
      if (sPos >= sLoop) {
        phase = 'loop';
        entryT = t;
        phi = (sPos - sLoop) / Rc;
        om = vAlong / Rc;
      }
    } else if (phase === 'loop') {
      // RK4 on (φ, ω): φ'' = −(g/Rc) sin φ
      const k1t = om, k1o = acc(phi);
      const k2t = om + 0.5 * dt * k1o, k2o = acc(phi + 0.5 * dt * k1t);
      const k3t = om + 0.5 * dt * k2o, k3o = acc(phi + 0.5 * dt * k2t);
      const k4t = om + dt * k3o, k4o = acc(phi + dt * k3t);
      phi += (dt / 6) * (k1t + 2 * k2t + 2 * k3t + k4t);
      om += (dt / 6) * (k1o + 2 * k2o + 2 * k3o + k4o);
      x = Rc * Math.sin(phi);
      y = R - Rc * Math.cos(phi);
      z = (-dz * phi) / (2 * Math.PI);
      th = phi;
      // normal force per unit mass (track pushes towards the centre): N/m = ω²Rc + g cos φ
      const Nm = om * om * Rc + G * Math.cos(phi);
      if (Nm <= 0 && !leave) {
        phase = 'air';
        leave = {t, deg: (phi * 180) / Math.PI, x, y, N: m * Nm};
        vx = Rc * om * Math.cos(phi);
        vy = Rc * om * Math.sin(phi);
        vz = vzLoop(om);
        spin = om;
      }
      if (phi >= 2 * Math.PI) {
        phase = 'exit';
        exitT = t;
        vx = om * Rc;
      }
    } else if (phase === 'air') {
      x += vx * dt;
      y += vy * dt - 0.5 * G * dt * dt;
      z += vz * dt;
      vy -= G * dt;
      th += spin * dt;
      const ddx = x, ddy = y - R;
      const d = Math.hypot(ddx, ddy);
      if (d >= Rc) {
        // lands back on the inside of the loop: inelastic hit (soft bumpers), keeps its tangential speed
        const nx = ddx / d, ny = ddy / d;
        const vn = vx * nx + vy * ny;
        const vtx = vx - vn * nx, vty = vy - vn * ny;
        let f = Math.atan2(ddx, -ddy);
        if (f < 0) f += 2 * Math.PI;
        // tangential direction of increasing φ: (cos φ, sin φ)
        const vt = vtx * Math.cos(f) + vty * Math.sin(f);
        phi = f;
        om = vt / Rc;
        land = {t, deg: (f * 180) / Math.PI, x, y, vn: Math.abs(vn)};
        phase = 'reloop';
        x = Rc * Math.sin(phi);
        y = R - Rc * Math.cos(phi);
      }
    } else if (phase === 'reloop') {
      const k1t = om, k1o = acc(phi);
      const k2t = om + 0.5 * dt * k1o, k2o = acc(phi + 0.5 * dt * k1t);
      const k3t = om + 0.5 * dt * k2o, k3o = acc(phi + 0.5 * dt * k2t);
      const k4t = om + dt * k3o, k4o = acc(phi + dt * k3t);
      phi += (dt / 6) * (k1t + 2 * k2t + 2 * k3t + k4t);
      om += (dt / 6) * (k1o + 2 * k2o + 2 * k3o + k4o);
      x = Rc * Math.sin(phi);
      y = R - Rc * Math.cos(phi);
      // the cart turns back to the track direction over ~0.2 s after the hit
      const target = phi;
      let dth = target - th;
      while (dth > Math.PI) dth -= 2 * Math.PI;
      while (dth < -Math.PI) dth += 2 * Math.PI;
      th += dth * Math.min(1, dt / 0.08);
      if (phi >= 2 * Math.PI) {
        phase = 'exit';
        exitT = t;
        vx = om * Rc;
        z = -dz;
      }
    } else {
      // exit run with a gentle brake (comes to a stop on the brake run)
      vx = Math.max(0, vx - (P.brake ?? 0.7) * G * dt);
      x += vx * dt;
      y = c;
      z = -dz;
      let dth = 2 * Math.PI - th;
      th += dth * Math.min(1, dt / 0.08);
    }
    if (k % every === 0) push();
  }
  const theoryMakes = hRel >= 2.5 * Rc;
  const theoryDeg = theoryMakes ? null : (Math.acos((2 - (2 * hRel) / Rc) / 3) * 180) / Math.PI;
  const verify = {
    sim: 'loop-cart',
    method: 'exact equation of motion along the track (energy + RK4 on the loop), free flight when the normal force would turn negative',
    massKg: m,
    startCOMOverLoopRadius: r5(hRel / Rc),
    needed: 2.5,
    theoryMakes,
    simMakes: !leave,
    leaveDegSim: leave && r5(leave.deg),
    leaveDegTheory: theoryDeg && r5(theoryDeg),
    landDeg: land && r5(land.deg),
    landTime: land && r5(land.t),
    startSurfaceOverLoopTop: r5(Hs - 2 * R),
  };
  verify.pass = verify.simMakes === theoryMakes && (theoryMakes || Math.abs(leave.deg - theoryDeg) < 0.3);
  // set pieces: loop track as a ribbon (approach + helix loop + exit), start tower, LOOP TOP line
  const track = [];
  surf.forEach((q) => track.push([r5(q.x), r5(q.y), 0]));
  for (let i = 1; i <= 240; i++) {
    const f = (2 * Math.PI * i) / 240;
    track.push([r5(R * Math.sin(f)), r5(R - R * Math.cos(f)), r5((-dz * f) / (2 * Math.PI))]);
  }
  for (let i = 1; i <= 40; i++) track.push([r5((i / 40) * 26), 0, -dz]);
  return {
    out: {
      sim: 'loop-cart', generic: true, hz: REC_HZ, frames: fr.length / 7, bodies: [fr],
      objects: [{key: 'A', shape: 'box', size: [2.4, 1.6, 1.3], color: P.cartColor ?? '#d7dee8', look: 'pilot-cart', trail: true}],
      decisionStart: entryT !== null ? r5(entryT) : null, // nothing from here on may be shown before the pick (the loop ride decides it)
      statics: [
        {shape: 'box', size: [3.2, Hs, 3.2], pos: [r5(x0 - 1.2), r5(Hs / 2), 0], color: '#2b3b52', material: 'tower'},
      ],
      loopTrack: {pts: track, width: 1.6, R, startSurface: Hs},
      marks: [{y: 2 * R, label: 'LOOP TOP'}],
      grid: {pos: [0, 0, -R - 3], w: 40, h: 14},
      cams: {wide: {pos: [-4, 3, 30], target: [-4, 6, 0], fov: 50}, push: {pos: [-4, 3, 27]}, reveal: {pos: [2, 4, 16], target: [0, 6, 0], fov: 46},
        replay: {pos: [10, 6, 6], target: [0, 7, -1], fov: 46}, outro: {pos: [0, 4, 20], target: [0, 5, 0], fov: 46}},
      events: [leave && {t: r5(leave.t), type: 'liftoff', key: 'A', size: 1, pos: [leave.x, leave.y, 0]}, land && {t: r5(land.t), type: 'impact', key: 'A', size: 1.2, pos: [land.x, land.y, 0]}].filter(Boolean),
      diagram: {kind: 'bars', words: 0, bars: [{label: '', value: r5(hRel / Rc), color: '#ff6b6b'}], line: 2.5},
    },
    verify,
  };
}

// ---------------------------------------------------------------- hinged board: faster than g
export function hingedBoard(pz) {
  const P = pz.params;
  const dt = 1 / 4800;
  const w = world(dt);
  floor(w, 0.6, 0.2);
  // `scale` (default 1) builds the SAME geometry bigger (full-scale Shorts). Every length scales, densities
  // stay, so every mass ratio is unchanged and the outcome is identical; times scale with sqrt(scale).
  const s = P.scale ?? 1;
  const L = P.L * s;
  const th = (P.angleDeg * Math.PI) / 180;
  const T = 0.02 * s;
  const W = 0.18 * s;
  const baseH = 0.04 * s;
  w.createCollider(RAPIER.ColliderDesc.cuboid(L / 2 + 0.05 * s, baseH / 2, W / 2).setTranslation(L / 2, baseH / 2, 0).setFriction(0.6)); // base board
  const anchor = w.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, baseH + T / 2, 0));
  // board frame: local x along the board from the hinge
  const cx = (L / 2) * Math.cos(th);
  const cy = baseH + T / 2 + (L / 2) * Math.sin(th);
  const board = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(cx, cy, 0).setRotation(qZ(th)).setCanSleep(false).setCcdEnabled(true));
  w.createCollider(RAPIER.ColliderDesc.cuboid(L / 2, T / 2, W / 2).setDensity(600).setFriction(0.5), board);
  // cup (open box, light) at P.cupAt from the hinge; tee platform at the free end (stays level at the start angle)
  const cupR = P.cupR * s;
  const r = P.r * s;
  const cupH = P.cupH !== undefined ? P.cupH * s : Math.max(0.06 * s, 1.1 * r); // walls taller than the ball's radius, or it can't stay in
  const cupX = P.cupAt * s - L / 2;
  const wall = 0.004 * s;
  const light = 50;
  const parts = [
    [cupX, T / 2 + wall / 2, 0, cupR, wall / 2, cupR],
    [cupX - cupR, T / 2 + cupH / 2, 0, wall / 2, cupH / 2, cupR],
    [cupX + cupR, T / 2 + cupH / 2, 0, wall / 2, cupH / 2, cupR],
    [cupX, T / 2 + cupH / 2, -cupR, cupR, cupH / 2, wall / 2],
    [cupX, T / 2 + cupH / 2, cupR, cupR, cupH / 2, wall / 2],
  ];
  for (const [x, y, z, hx, hy, hz] of parts) w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setDensity(light).setFriction(0.5).setRestitution(0.05), board);
  const teeH = P.teeH * s;
  const e = 0.01 * s;
  // tee post + small level platform at the end
  w.createCollider(RAPIER.ColliderDesc.cuboid(0.004 * s, teeH / 2, 0.004 * s).setTranslation(L / 2 - e, T / 2 + teeH / 2, 0).setDensity(light), board);
  w.createCollider(RAPIER.ColliderDesc.cuboid(0.02 * s, 0.002 * s, 0.02 * s).setTranslation(L / 2 - e, T / 2 + teeH, 0).setRotation(qZ(-th)).setDensity(light).setFriction(1.0), board);
  w.createImpulseJoint(RAPIER.JointData.revolute({x: 0, y: 0, z: 0}, {x: -L / 2, y: 0, z: 0}, {x: 0, y: 0, z: 1}), anchor, board, true);
  // ball resting on the platform
  const plat = {x: L / 2 - e, y: T / 2 + teeH + 0.002 * s};
  const bx = cx + plat.x * Math.cos(th) - plat.y * Math.sin(th);
  const by = cy + plat.x * Math.sin(th) + plat.y * Math.cos(th);
  const ballB = ball(w, {x: bx, y: by + r + 0.0005 * s, r, m: 0.045 * s ** 3, rest: 0.1, fric: 0.6, ccd: true});
  const bodies = [board, ballB];
  // let the ball settle on the platform with the board held (0.2 s, not recorded), then release
  board.setBodyType(RAPIER.RigidBodyType.Fixed, true);
  for (let k = 0; k < 0.2 / dt; k++) w.step();
  board.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
  let tipAcc = null;
  const tipY = [];
  let landed = null;
  let ballIn = null;
  const rec = runRec(w, bodies, P.duration ?? 1.4, dt, (t, k) => {
    const q = board.rotation();
    const ang = 2 * Math.atan2(q.z, q.w);
    if (k <= 41) tipY.push(baseH + T / 2 + L * Math.sin(ang));
    if (landed === null && ang < 0.02) landed = t;
  });
  if (tipY.length > 40) tipAcc = (2 * (tipY[0] - tipY[40])) / (40 * dt) ** 2; // average over the first 10 ms
  // where did the ball end up? (cup frame)
  const q = board.rotation();
  const ang = 2 * Math.atan2(q.z, q.w);
  const bp = ballB.translation();
  const bc = board.translation();
  const lx = (bp.x - bc.x) * Math.cos(ang) + (bp.y - bc.y) * Math.sin(ang);
  const ly = -(bp.x - bc.x) * Math.sin(ang) + (bp.y - bc.y) * Math.cos(ang);
  const inCup = Math.abs(lx - cupX) < cupR && Math.abs(bp.z) < cupR && ly < T / 2 + cupH && ly > 0;
  // optional: the board's free tip as its own recorded track (a trail marker, drawn as a trail only)
  const objs = [];
  if (P.tipTrail) {
    const fb = rec.frames[0];
    const tip = [];
    const V = new RAPIER.Vector3(0, 0, 0);
    void V;
    for (let j = 0; j < fb.length; j += 7) {
      const [x, y, z, qx, qy, qz, qw] = fb.slice(j, j + 7);
      const a2 = 2 * Math.atan2(qz, qw);
      void qx;
      void qy;
      tip.push(x + (L / 2) * Math.cos(a2) - (T / 2) * Math.sin(a2), y + (L / 2) * Math.sin(a2) + (T / 2) * Math.cos(a2), z, 0, 0, 0, 1);
    }
    rec.frames.push(tip);
    objs.push({key: 'TIP', shape: 'sphere', size: [0.02 * s], color: P.tipTrail, look: 'marker', trail: true});
  }
  // the ball's arrival in the cup (for the answer timing): first recorded frame inside the cup
  {
    const fb = rec.frames[1];
    const f0 = rec.frames[0];
    for (let j = 0; j < fb.length; j += 7) {
      const a2 = 2 * Math.atan2(f0[j + 5], f0[j + 6]);
      const dx = fb[j] - f0[j];
      const dy = fb[j + 1] - f0[j + 1];
      const lx2 = dx * Math.cos(a2) + dy * Math.sin(a2);
      const ly2 = -dx * Math.sin(a2) + dy * Math.cos(a2);
      if (Math.abs(lx2 - cupX) < cupR && ly2 < T / 2 + cupH) {
        ballIn = j / 7 / REC_HZ;
        break;
      }
    }
  }
  void ballIn;
  // theory (uniform rod about its end): tip vertical acceleration = (3/2) g cos²θ at release
  const tipTheory = 1.5 * G * Math.cos(th) ** 2;
  // the 'clear margin' regime: the tip must clearly outrun g (≥ 1.1 g needs a start angle ≲ 31°; the limit is 35.3°)
  const verify = {sim: 'hinged-board', scale: s, startAngleDeg: P.angleDeg, clearMargin: tipTheory / G >= 1.1, tipAccelSim_g: tipAcc && r5(tipAcc / G), tipAccelTheory_g: r5(tipTheory / G), ballInCup: inCup, ballEntersCupAt: ballIn && r5(ballIn), boardFlatAt: landed && r5(landed)};
  verify.pass = inCup && tipAcc !== null && rel(tipAcc, tipTheory) < 0.08;
  const C = P.colors ?? {board: '#ffd23f', cup: '#ff3c78', ball: '#2ec4b6'};
  const k = (v) => v * s;
  return {
    out: out('hinged-board', rec, [
      {key: 'BOARD', shape: 'compound', noSize: true, color: C.board, parts: [{shape: 'box', size: [L, T, W], pos: [0, 0, 0], color: C.board}, ...(P.cupLook === 'mug' ? [{shape: 'cup', size: [cupR, cupH], pos: [cupX, T / 2, 0], color: C.cup, inner: C.cupIn ?? C.cup, rim: C.cupRim ?? '#fff4ea'}] : parts.map(([x, y, z, hx, hy, hz], j) => ({shape: 'box', size: [hx * 2, hy * 2, hz * 2], pos: [x, y, z], color: j === 0 ? C.cupIn ?? C.cup : C.cup, ...(j > 0 && P.cupWallOpacity !== undefined ? {opacity: P.cupWallOpacity} : {})}))), {shape: 'box', size: [0.008 * s, teeH, 0.008 * s], pos: [L / 2 - e, T / 2 + teeH / 2, 0], color: '#ffffff'}]},
      {key: 'A', shape: 'sphere', size: [r], color: C.ball, look: 'glossy', trail: true, ...(P.ballTrail ? {trailColor: P.ballTrail} : {}), ...(P.ballPattern ? {pattern: P.ballPattern, stripe: C.stripe} : {})},
      ...objs,
    ], {
      statics: [
        {shape: 'box', size: [L + 0.1 * s, baseH, W], pos: [L / 2, baseH / 2, 0], color: C.base ?? '#5b4fc9'},
        {shape: 'cylinder', size: [0.012 * s, W + 0.02 * s], pos: [0, baseH + T / 2, 0], rot: [Math.PI / 2, 0, 0], color: '#ffffff', visualOnly: true},
        // the prop stick: holds the board until the release (hidden from the first moment of the fall)
        {shape: 'box', size: [0.015 * s, by - 0.02 * s, 0.015 * s], pos: [L * Math.cos(th) - 0.04 * s, (by - 0.02 * s) / 2, 0.06 * s], color: C.prop ?? '#e8e6ff', visualOnly: true, hideAfter: 0},
      ],
      grid: {pos: [k(0.5), 0, k(-0.5)], w: k(2.2), h: k(1.0)},
      cams: {wide: {pos: [k(0.55), k(0.45), k(1.7)], target: [k(0.5), k(0.3), 0], fov: 44}, push: {pos: [k(0.55), k(0.42), k(1.45)]}, reveal: {pos: [k(0.6), k(0.38), k(1.45)], target: [k(0.55), k(0.28), 0], fov: 44},
        replay: {pos: [k(1.05), k(0.16), k(0.55)], target: [k(0.78), k(0.12), 0], fov: 50}, outro: {pos: [k(0.55), k(0.42), k(1.6)], target: [k(0.5), k(0.28), 0], fov: 44},
        hook: {pos: [k(0.95), k(0.34), k(1.05)], target: [k(0.6), k(0.2), 0], fov: 46}},
      events: [{t: r5(landed ?? 0.35), type: 'impact', key: 'BOARD', size: 0.6 * s, pos: [k(0.8), k(0.05), 0]}, ...(ballIn ? [{t: r5(ballIn), type: 'in-cup', key: 'A'}] : [])],
      decisionStart: 0, // the release is the deciding moment: nothing may move before the pick
      diagram: {kind: 'strobe', words: 0, plane: 'xy', bodies: [1], tipOf: {body: 0, L, baseY: baseH + T / 2}, from: 0, to: (landed ?? 0.35) + 0.02, step: 0.03, ground: 0},
    }),
    verify,
  };
}

export const GENERIC_SIMS = {
  'drop-pair': dropPair,
  'drop-launch': dropLaunch,
  'drop-heights': dropHeights,
  'stack-bounce': stackBounce,
  'tilt-ramp': tiltRamp,
  'loop-heights': loopHeights,
  'harmonic-stack': harmonicStack,
  'dome-slide': domeSlide,
  'hinged-board': hingedBoard,
  'loop-cart': loopCart,
};
