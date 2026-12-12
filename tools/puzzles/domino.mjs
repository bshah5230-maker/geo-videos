// Growing-domino chain in Rapier (shared by simulate.mjs and parameter exploration).
import RAPIER from '@dimforge/rapier3d-compat';

const G = 9.81;
const REC_HZ = 240;
const r5 = (v) => Math.round(v * 1e5) / 1e5;
const quatZ = (a) => ({x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2)});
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

export function dominoRun(P, record = true) {
  const world = new RAPIER.World({x: 0, y: -G, z: 0});
  const DT = 1 / (P.simHz ?? 2400); // must divide the 240 Hz recording rate
  world.timestep = DT;
  world.numSolverIterations = 8;
  world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 10).setTranslation(15, -0.5, 0).setFriction(P.floorFriction ?? 0.6));
  const dims = [];
  let x = 0;
  for (let i = 0; i < P.count; i++) {
    const h = P.firstHeight * P.growth ** i;
    const t = h * P.thickness;
    const w = h * P.width;
    if (i > 0) x += dims[i - 1].t / 2 + P.gap * dims[i - 1].h + t / 2;
    dims.push({h, t, w, x});
  }
  // The nudge: the first (tiny) domino starts tilted just past its balance point, pivoting on its
  // front edge, with zero speed (the gentlest possible push).
  const phi = Math.atan(dims[0].t / dims[0].h) + ((P.nudgeDeg ?? 1) * Math.PI) / 180;
  const bodies = dims.map((d, i) => {
    let pos = {x: d.x, y: d.h / 2, z: 0};
    let rot = {x: 0, y: 0, z: 0, w: 1};
    if (i === 0) {
      const ex = d.x + d.t / 2;
      pos = {x: ex + (-d.t / 2) * Math.cos(phi) + (d.h / 2) * Math.sin(phi), y: (d.t / 2) * Math.sin(phi) + (d.h / 2) * Math.cos(phi), z: 0};
      rot = quatZ(-phi);
    }
    const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setRotation(rot).setCanSleep(false));
    world.createCollider(RAPIER.ColliderDesc.cuboid(d.t / 2, d.h / 2, d.w / 2).setDensity(P.density ?? 700).setFriction(P.dominoFriction ?? 0.4).setRestitution(0), b);
    return b;
  });
  const rec = recorder(bodies);
  const steps = Math.round((P.duration ?? 8) / DT);
  const every = Math.round(1 / DT / REC_HZ);
  const fallen = dims.map(() => null); // tilt > 45°
  const landed = dims.map(() => null); // tilt > 75°
  const touched = dims.map(() => null); // first hit from the previous domino
  if (record) rec.push();
  const tilt = (b) => {
    const q = b.rotation();
    // angle of local Y from world Y
    const yy = 1 - 2 * (q.x * q.x + q.z * q.z);
    return Math.acos(Math.max(-1, Math.min(1, yy)));
  };
  for (let k = 1; k <= steps; k++) {
    world.step();
    const t = k * DT;
    bodies.forEach((b, i) => {
      const a = tilt(b);
      if (touched[i] === null && i > 0 && a > 0.004) touched[i] = t;
      if (fallen[i] === null && a > Math.PI / 4) fallen[i] = t;
      if (landed[i] === null && a > (75 * Math.PI) / 180) landed[i] = t;
    });
    if (record && k % every === 0) rec.push();
  }
  return {dims, rec, fallen, landed, touched, bodies};
}

