// Character motion for the stick rig: a pure function of time (deterministic, so any frame can be rendered alone).
// Layers, bottom to top:
//   1. base: constant idle (breathing, weight shift, micro head drift) or sampled motion clips (retargeted library)
//   2. gestures: authored poses (joint angles) blended hold-then-move, with anticipation + overshoot (back easing),
//      per-chain overlap (head leads, elbows/wrists follow 2-3 frames later)
//   3. look-at: head follows a target through a critically damped spring; eyes lead (faster), residual goes to the eyes
//   4. IK: analytic two-bone IK for legs (feet planted on the floor, soles flat) and for a gripping hand
//   5. secondary: spring on the backpack (follow-through after the body moves)
// Steps: a turn moves the feet in two small lifted steps while the body yaw eases round.
import * as THREE from 'three';
import type {Face, Joints, JointName, LiveFace, Pose} from './StickPilot';

const D = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const smooth = (x: number) => {
  const u = clamp(x, 0, 1);
  return u * u * (3 - 2 * u);
};
// ease-in-out-back: a little anticipation at the start, a little overshoot at the end (c ~ 1.1 => ~4-5 %)
const backInOut = (x: number, c1 = 1.1) => {
  const u = clamp(x, 0, 1);
  const c2 = c1 * 1.525;
  return u < 0.5 ? ((2 * u) ** 2 * ((c2 + 1) * 2 * u - c2)) / 2 : ((2 * u - 2) ** 2 * ((c2 + 1) * (u * 2 - 2) + c2) + 2) / 2;
};
// deterministic hash noise
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const vnoise = (t: number, seed: number) => {
  const i = Math.floor(t);
  const f = t - i;
  const a = hash(i + seed * 17.3);
  const b = hash(i + 1 + seed * 17.3);
  return (a + (b - a) * smooth(f)) * 2 - 1;
};

// ---- rig dimensions (metres), matching StickPilot
export const RIG = {pelvisY: 0.95, hipX: 0.075, thigh: 0.44, shin: 0.4, ankleToSole: 0.07, shoulderY: 0.44, shoulderX: 0.075, upper: 0.3, fore: 0.25, neckY: 0.55, headC: 0.13};

// ---- pose angles -> joint quaternions (same conventions as StickPilot)
const eul = (x: number, y: number, z: number, o: THREE.EulerOrder = 'XYZ') => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, o));
export const poseQuats = (p: Pose): Required<Pick<Joints, 'pelvis' | 'spine' | 'head' | 'shoulderL' | 'shoulderR' | 'elbowL' | 'elbowR' | 'hipL' | 'hipR' | 'kneeL' | 'kneeR'>> => {
  const rt = p.root ?? {};
  const sp = p.spine ?? {};
  const hd = p.head ?? {};
  const arm = (a: Pose['armL'] = {}, side: number) => eul(-(a.fwd ?? 0) * D, (a.twist ?? 0) * D * side, (a.out ?? 12) * D * side, 'YXZ');
  const leg = (l: Pose['legL'] = {}, side: number) => eul(-(l.fwd ?? 0) * D, 0, (l.out ?? 3) * D * side, 'YXZ');
  return {
    pelvis: eul((rt.rx ?? 0) * D, (rt.ry ?? 0) * D, (rt.rz ?? 0) * D, 'YXZ'),
    spine: eul((sp.x ?? 0) * D, (sp.y ?? 0) * D, (sp.z ?? 0) * D, 'YXZ'),
    head: eul((hd.x ?? 0) * D, (hd.y ?? 0) * D, (hd.z ?? 0) * D, 'YXZ'),
    shoulderL: arm(p.armL, 1),
    shoulderR: arm(p.armR, -1),
    elbowL: eul(-(p.armL?.elbow ?? 8) * D, 0, 0),
    elbowR: eul(-(p.armR?.elbow ?? 8) * D, 0, 0),
    hipL: leg(p.legL, 1),
    hipR: leg(p.legR, -1),
    kneeL: eul((p.legL?.knee ?? 0) * D, 0, 0),
    kneeR: eul((p.legR?.knee ?? 0) * D, 0, 0),
  };
};

export type MotionKey = {t: number; pose: string; lever?: number; dur?: number};
export type LookKey = {t: number; target: 'camera' | 'question' | 'ball' | 'lever' | [number, number, number] | null};
export type GripKey = {t: number; hand: 'L' | 'R'; on: boolean};
export type StepKey = {t: number; yaw: number; dur?: number};
// a motion-clip library already converted to this rig's joints (e.g. a retargeted CC0 library)
export type Clip = {dur: number; n: number; pelvisQ: number[][]; spine: number[][]; head: number[][]; pelvisOff: number[][]; shoulderL: number[][]; shoulderR: number[][]; elbowL: number[]; elbowR: number[]; footL: number[][]; footR: number[][]};
export type ClipLib = {fps: number; clips: Record<string, Clip>};
export type BaseKey = {t: number; clip: string; speed?: number; loop?: boolean; at?: number};
export type MotionConfig = {
  rig?: Partial<typeof RIG>; // body dimensions (another rig, e.g. the cartoon one)
  model?: 'stick' | 'toon';
  lib?: ClipLib;
  base?: BaseKey[]; // base clip track (crossfaded); pose '@base' or pose.fromBase use it
  idleClip?: string; // clip whose motion is always layered on top (life), default the first base clip
  exaggerate?: number; // amplitude of idle / life layers (1 = natural, 2 = cartoon for phones)
  calm?: {breath?: number; shift?: number; drift?: number; clipSmooth?: number};
  quiet?: boolean; // no idle motion at all: no breathing sway, weight shift, head drift, idle clip or backpack spring (the body stays still) // idle: breath period (s), weight-shift and head-drift amounts (0..1), clip low-pass window (s, default 0.3: removes sampled-clip jitter)
  poses: Record<string, Pose>;
  at: [number, number, number];
  yaw?: number;
  keys: MotionKey[];
  look?: LookKey[];
  grip?: GripKey[];
  steps?: StepKey[];
  stance?: number; // half distance between the feet (m)
  freeLegs?: boolean | [number, number][]; // legs follow the poses (running, swimming in the air) instead of standing on the floor; or only within these time windows
  lever?: {at: [number, number, number]; len?: number; ready?: number; pulled?: number; height?: number};
};
export type World = {
  camAt: (vt: number) => {pos: THREE.Vector3; target: THREE.Vector3; fov: number};
  objAt?: (key: string, vt: number) => THREE.Vector3 | null;
};

// free legs everywhere, or only inside the given time windows (airborne, running, lying); feet planted (IK) otherwise
const isFree = (cfg: {freeLegs?: boolean | [number, number][]}, t: number) => Array.isArray(cfg.freeLegs) ? cfg.freeLegs.some(([a, b]) => t >= a && t < b) : !!cfg.freeLegs;

// per-joint timing offsets (s): negative = leads. Head leads, hands trail (overlap / follow-through)
const DELAY: Partial<Record<JointName, number>> = {head: -0.05, pelvis: 0, spine: 0.0, shoulderL: 0.02, shoulderR: 0.02, elbowL: 0.07, elbowR: 0.07, hipL: 0, hipR: 0, kneeL: 0, kneeR: 0};
const BACKY: Partial<Record<JointName, boolean>> = {head: true, shoulderL: true, shoulderR: true, elbowL: true, elbowR: true, spine: true};

// which key interval is active at t (hold, then move during the last `dur` seconds before each key)
const keyBlend = (keys: MotionKey[], t: number) => {
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].t - (keys[i + 1].dur ?? 0.38) <= t) i++;
  const a = keys[i];
  const b = keys[Math.min(keys.length - 1, i + 1)];
  if (b === a) return {a, b, x: 0};
  const dur = b.dur ?? 0.38;
  return {a, b, x: (t - (b.t - dur)) / dur};
};


type CS = {q: Partial<Record<JointName, THREE.Quaternion>>; pelvisOff: THREE.Vector3; foot: {L: THREE.Vector3; R: THREE.Vector3}};
const Q = (a: number[]) => new THREE.Quaternion(a[0], a[1], a[2], a[3]);
const V = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const clipCache = new WeakMap<Clip, unknown>();
const clipAt = (lib: ClipLib | undefined, name: string, lt: number, loop = true): CS | null => {
  const c = lib?.clips[name];
  if (!c) return null;
  void clipCache;
  let f = lt * lib!.fps;
  const last = c.n - 1;
  f = loop ? ((f % last) + last) % last : clamp(f, 0, last);
  const i = Math.floor(f);
  const j = Math.min(last, i + 1);
  const u = f - i;
  const sq = (arr: number[][]) => Q(arr[i]).slerp(Q(arr[j]), u);
  const sv = (arr: number[][]) => V(arr[i]).lerp(V(arr[j]), u);
  return {
    q: {pelvis: sq(c.pelvisQ), spine: sq(c.spine), head: sq(c.head), shoulderL: sq(c.shoulderL), shoulderR: sq(c.shoulderR), elbowL: eul(-(c.elbowL[i] * (1 - u) + c.elbowL[j] * u), 0, 0), elbowR: eul(-(c.elbowR[i] * (1 - u) + c.elbowR[j] * u), 0, 0)},
    pelvisOff: sv(c.pelvisOff),
    foot: {L: sv(c.footL), R: sv(c.footR)},
  };
};
const mixCS = (a: CS, b: CS, w: number): CS => {
  const q: CS['q'] = {};
  for (const k of Object.keys(a.q) as JointName[]) q[k] = a.q[k]!.clone().slerp(b.q[k] ?? a.q[k]!, w);
  return {q, pelvisOff: a.pelvisOff.clone().lerp(b.pelvisOff, w), foot: {L: a.foot.L.clone().lerp(b.foot.L, w), R: a.foot.R.clone().lerp(b.foot.R, w)}};
};
// low-passed clip sample: the mean of 5 samples across a window (sampled motion capture carries frame-to-frame noise)
let clipWin = 0.3;
const clipAtS = (lib: ClipLib | undefined, name: string, lt: number, loop = true): CS | null => {
  if (clipWin <= 0) return clipAt(lib, name, lt, loop);
  let m: CS | null = null;
  for (let k = 0; k < 5; k++) {
    const c = clipAt(lib, name, lt + clipWin * (k / 4 - 0.5), loop);
    if (!c) return null;
    m = m ? mixCS(m, c, 1 / (k + 1)) : c;
  }
  return m;
};
// base track: the active clip, crossfaded (0.35 s) from the previous one
const baseAt = (cfg: MotionConfig, t: number): CS | null => {
  const ks = cfg.base ?? [];
  if (!ks.length || !cfg.lib) return null;
  let i = 0;
  while (i < ks.length - 1 && ks[i + 1].t <= t) i++;
  const smp = (k: BaseKey) => clipAtS(cfg.lib, k.clip, cfg.quiet ? (k.at ?? 0) : Math.max(0, t - k.t) * (k.speed ?? 1) + (k.at ?? 0), k.loop ?? true);
  const cur = smp(ks[i]);
  if (!cur) return null;
  const x = (t - ks[i].t) / 0.35;
  if (i === 0 || x >= 1) return cur;
  const prev = smp(ks[i - 1]);
  return prev ? mixCS(prev, cur, smooth(x)) : cur;
};
// the standing reference the clips are measured against (first frame of the idle clip)
const refOf = (cfg: MotionConfig): CS | null => clipAtS(cfg.lib, cfg.idleClip ?? cfg.base?.[0]?.clip ?? '', 0);
const PART: Partial<Record<JointName, string>> = {pelvis: 'pelvis', spine: 'spine', head: 'head', shoulderL: 'arms', shoulderR: 'arms', elbowL: 'arms', elbowR: 'arms'};
const usesBase = (cfg: MotionConfig, name: string, part: string) => name === '@base' || !!cfg.poses[name]?.fromBase?.includes(part as never);

const gesture = (cfg: MotionConfig, t: number) => {
  const out: Partial<Record<JointName, THREE.Quaternion>> = {};
  const qs = new Map<string, ReturnType<typeof poseQuats>>();
  const q = (name: string) => {
    if (!qs.has(name)) qs.set(name, poseQuats(cfg.poses[name] ?? {}));
    return qs.get(name)!;
  };
  for (const j of ['pelvis', 'spine', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR'] as JointName[]) {
    const {a, b, x} = keyBlend(cfg.keys, t - (DELAY[j] ?? 0));
    const dur = b.dur ?? 0.38;
    const w = BACKY[j] ? backInOut(x) : smooth(x);
    void dur;
    let bs = usesBase(cfg, a.pose, PART[j]!) || usesBase(cfg, b.pose, PART[j]!) ? baseAt(cfg, t - (DELAY[j] ?? 0)) : null;
    // torso and head from a clip are taken relative to the standing reference (its first idle frame = our upright)
    const rf = bs && (j === 'pelvis' || j === 'spine' || j === 'head') ? refOf(cfg) : null;
    if (bs && rf) bs = {...bs, q: {...bs.q, [j]: bs.q[j]!.clone().multiply(rf.q[j]!.clone().invert())}};
    const qa = bs && usesBase(cfg, a.pose, PART[j]!) ? bs.q[j] ?? new THREE.Quaternion() : (q(a.pose) as Record<string, THREE.Quaternion>)[j];
    const qb = bs && usesBase(cfg, b.pose, PART[j]!) ? bs.q[j] ?? new THREE.Quaternion() : (q(b.pose) as Record<string, THREE.Quaternion>)[j];
    // slerp beyond [0,1] for anticipation/overshoot
    out[j] = w >= 0 && w <= 1 ? qa.clone().slerp(qb, w) : extrap(qa, qb, w);
  }
  const {a, b, x} = keyBlend(cfg.keys, t);
  const w = smooth(x);
  const pa = cfg.poses[a.pose] ?? {};
  const pb = cfg.poses[b.pose] ?? {};
  const crouch = (pa.root?.y ?? 0) * (1 - w) + (pb.root?.y ?? 0) * w;
  const lever = (a.lever ?? 0) * (1 - backInOut(x, 0.6)) + (b.lever ?? a.lever ?? 0) * backInOut(x, 0.6);
  const face: [string, string, number] = [pa.face ?? 'neutral', pb.face ?? 'neutral', clamp((x - 0.25) / 0.3, 0, 1)];
  const thumbs = {L: !!(x < 0.5 ? pa.armL?.thumb : pb.armL?.thumb), R: !!(x < 0.5 ? pa.armR?.thumb : pb.armR?.thumb)};
  const shrug = (pa.shrug ?? 0) * (1 - w) + (pb.shrug ?? 0) * w;
  // squash & stretch: the pose's own value, overshooting on arrival (snappy in, slow settle)
  const sqA = pa.squash ?? 1;
  const sqB = pb.squash ?? 1;
  const squash = sqA + (sqB - sqA) * backInOut(x, 1.6);
  const hands = {L: (x < 0.35 ? pa.armL?.hand : pb.armL?.hand) ?? 'open', R: (x < 0.35 ? pa.armR?.hand : pb.armR?.hand) ?? 'open'};
  const hop = (pa.hop ?? 0) * (1 - w) + (pb.hop ?? 0) * w;
  const wr = (side: 'armL' | 'armR') => {
    const A = pa[side]?.wrist ?? [0, 0, 0];
    const B = pb[side]?.wrist ?? [0, 0, 0];
    return eul((A[0] + (B[0] - A[0]) * w) * D, (A[1] + (B[1] - A[1]) * w) * D, (A[2] + (B[2] - A[2]) * w) * D);
  };
  const legsBase = (usesBase(cfg, a.pose, 'legs') ? 1 - w : 0) + (usesBase(cfg, b.pose, 'legs') ? w : 0);
  if (isFree(cfg, t)) {
    for (const j of ['hipL', 'hipR', 'kneeL', 'kneeR'] as JointName[]) {
      const {a, b, x} = keyBlend(cfg.keys, t - 0.03);
      out[j] = (q(a.pose) as Record<string, THREE.Quaternion>)[j].clone().slerp((q(b.pose) as Record<string, THREE.Quaternion>)[j], backInOut(x));
    }
  }
  return {q: out, pa, pb, w, crouch, lever, face, thumbs, shrug, hop, squash, hands, wristL: wr('armL'), wristR: wr('armR'), legsBase};
};
const extrap = (qa: THREE.Quaternion, qb: THREE.Quaternion, w: number) => {
  // q(w) = qa * (qa^-1 qb)^w  for w outside [0,1]
  const d = qa.clone().invert().multiply(qb);
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const ang = 2 * Math.acos(clamp(d.w, -1, 1));
  if (ang < 1e-6) return qa.clone();
  const ax = new THREE.Vector3(d.x, d.y, d.z).normalize();
  return qa.clone().multiply(new THREE.Quaternion().setFromAxisAngle(ax, ang * w));
};

// body yaw + feet anchors from the step keys (world)
const stepsAt = (cfg: MotionConfig, t: number) => {
  const y0 = (cfg.yaw ?? 0) * D;
  const st = cfg.stance ?? 0.11;
  const ks = cfg.steps ?? [];
  let yaw = y0;
  let fromYaw = y0;
  let lift = {L: 0, R: 0};
  let footYaw = {L: y0, R: y0};
  for (const k of ks) {
    const dur = k.dur ?? 0.5;
    const to = k.yaw * D;
    if (t >= k.t) {
      yaw = to;
      footYaw = {L: to, R: to};
      fromYaw = to;
      continue;
    }
    if (t > k.t - dur) {
      const x = (t - (k.t - dur)) / dur;
      yaw = fromYaw + (to - fromYaw) * smooth(x);
      // two quick steps: the foot on the turn side first
      const first: 'L' | 'R' = to > fromYaw ? 'L' : 'R';
      const second: 'L' | 'R' = first === 'L' ? 'R' : 'L';
      const x1 = clamp(x / 0.5, 0, 1);
      const x2 = clamp((x - 0.45) / 0.55, 0, 1);
      footYaw = {...footYaw, [first]: fromYaw + (to - fromYaw) * smooth(x1), [second]: fromYaw + (to - fromYaw) * smooth(x2)} as {L: number; R: number};
      lift = {...lift, [first]: Math.sin(Math.PI * x1) * 0.07, [second]: Math.sin(Math.PI * x2) * 0.07} as {L: number; R: number};
    }
    break;
  }
  const c = new THREE.Vector3(...cfg.at);
  const foot = (side: 'L' | 'R') => {
    const s = side === 'L' ? 1 : -1;
    const fy = footYaw[side];
    return {pos: c.clone().add(new THREE.Vector3(Math.cos(fy) * st * s, lift[side], -Math.sin(fy) * st * s)), yaw: fy};
  };
  return {yaw, feet: {L: foot('L'), R: foot('R')}, lift};
};

// analytic two-bone IK. Returns the upper joint's world quaternion and the hinge angle (rad).
// bendSign +1: lower bone bends toward the joint's local +z (elbow); -1: toward -z (knee)
const twoBone = (S: THREE.Vector3, T: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, bendSign: 1 | -1) => {
  const dv = T.clone().sub(S);
  const c = clamp(dv.length(), Math.abs(a - b) + 1e-4, (a + b) * 0.9995);
  const u = dv.normalize();
  const w = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u)));
  if (w.lengthSq() < 1e-9) w.set(0, 0, 1);
  w.normalize();
  const alpha = Math.acos(clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1));
  const E = S.clone().add(u.clone().multiplyScalar(a * Math.cos(alpha))).add(w.clone().multiplyScalar(a * Math.sin(alpha)));
  const Tc = S.clone().add(u.clone().multiplyScalar(c));
  const y = S.clone().sub(E).normalize(); // bone runs along local -y
  const d = Tc.clone().sub(E).normalize();
  const cosT = -d.dot(y);
  let z = d.clone().add(y.clone().multiplyScalar(cosT));
  if (z.lengthSq() < 1e-9) z = w.clone();
  z.normalize().multiplyScalar(bendSign);
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return {q: new THREE.Quaternion().setFromRotationMatrix(m), hinge: Math.acos(clamp(cosT, -1, 1)), E};
};

export type MotionState = {joints: Joints; pelvisPos: [number, number, number]; rootPos: [number, number, number]; rootYaw: number; live: LiveFace; lever: number; thumbs: {L: boolean; R: boolean}; shoulderLift: [number, number]; hands: {L: string; R: string}; squash: number};

const leverGrip = (cfg: MotionConfig, lever: number) => {
  const lv = cfg.lever;
  if (!lv) return null;
  const y0 = (cfg.yaw ?? 0) * D;
  const len = lv.len ?? 1.1;
  const ang = ((lv.ready ?? 15) * (1 - lever) + (lv.pulled ?? -30) * lever) * D;
  const local = new THREE.Vector3(lv.at[0], lv.at[1] + (lv.height ?? 0.12) + len * Math.cos(ang), lv.at[2] + len * Math.sin(ang));
  return local.applyAxisAngle(new THREE.Vector3(0, 1, 0), y0).add(new THREE.Vector3(...cfg.at));
};

const lookTarget = (cfg: MotionConfig, world: World, t: number): THREE.Vector3 | null => {
  const ks = cfg.look ?? [];
  let k: LookKey | undefined;
  for (const x of ks) if (x.t <= t) k = x;
  if (!k || !k.target) return null;
  const tg = k.target;
  if (Array.isArray(tg)) return new THREE.Vector3(...tg);
  if (tg === 'camera') return world.camAt(t).pos.clone();
  if (tg === 'question') {
    // a point in front of the camera where the question box sits (upper part of the frame)
    const c = world.camAt(t);
    const f = c.target.clone().sub(c.pos).normalize();
    const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    const u = new THREE.Vector3().crossVectors(r, f);
    const th = Math.tan(((c.fov / 2) * Math.PI) / 180);
    const dd = Math.min(1.6, c.pos.distanceTo(c.target) * 0.45); // a point between the camera and the subject
    return c.pos.clone().add(f.clone().multiplyScalar(dd)).add(u.multiplyScalar(dd * th * 0.62)).add(r.multiplyScalar(-dd * th * 0.15));
  }
  if (tg === 'lever') return leverGrip(cfg, gesture(cfg, t).lever);
  if (tg === 'ball') return world.objAt?.('A', t) ?? null;
  if (typeof tg === 'string') return world.objAt?.(tg, t) ?? null; // any object by its key
  return null;
};

// head yaw/pitch wanted (radians, relative to the body yaw), clamped
const headWant = (cfg: MotionConfig, world: World, t: number, yaw: number): [number, number, number] => {
  const tg = lookTarget(cfg, world, t);
  if (!tg) return [0, 0, 0];
  const Rg = {...RIG, ...(cfg.rig ?? {})};
  const head = new THREE.Vector3(...cfg.at).add(new THREE.Vector3(0, Rg.pelvisY + Rg.neckY + Rg.headC * 0.9, 0));
  const d = tg.sub(head).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  const hy = Math.atan2(d.x, d.z);
  const hp = Math.atan2(d.y, Math.hypot(d.x, d.z));
  return [hy, hp, 1];
};

// critically damped springs integrated from t = 0 (deterministic for any frame)
// memo of integrated spring states per config (the state at step k is the same whatever frame asks for it,
// so continuing from the last cached step keeps every frame deterministic while avoiding re-integration)
type SpringState = [number, number, number, number, number, number, number, number, number, number];
const springMemo = new WeakMap<MotionConfig, SpringState[]>();
const springs = (cfg: MotionConfig, world: World, t: number) => {
  const dt = 1 / 60;
  const n = Math.max(1, Math.round(t / dt));
  let memo = springMemo.get(cfg);
  if (!memo) {
    const w0 = headWant(cfg, world, 0, stepsAt(cfg, 0).yaw);
    const h0 = clamp(w0[0], -1.65, 1.65) * w0[2];
    const p0 = clamp(w0[1], -0.6, 0.5) * w0[2];
    memo = [[h0, 0, p0, 0, h0, p0, 0, 0, 0, 0]];
    springMemo.set(cfg, memo);
  }
  const k0 = Math.min(n, memo.length - 1);
  let [hy, hyv, hp, hpv, ey, ep, pk, pkv, prevZ, prevV] = memo[k0];
  for (let k = k0 + 1; k <= n; k++) {
    const tk = k * dt;
    const yaw = stepsAt(cfg, tk).yaw;
    const [wy, wp, on] = headWant(cfg, world, tk, yaw);
    const ty = clamp(wy, -1.65, 1.65) * on;
    const tp = clamp(wp, -0.6, 0.5) * on;
    // eyes: fast (they lead); head: slower spring
    const we = 40;
    ey += (ty - ey) * (1 - Math.exp(-we * dt));
    ep += (tp - ep) * (1 - Math.exp(-we * dt));
    const wh = 13; // snappy head (cartoon timing)
    hyv += (wh * wh * (ty - hy) - 2 * wh * hyv) * dt;
    hy += hyv * dt;
    hpv += (wh * wh * (tp - hp) - 2 * wh * hpv) * dt;
    hp += hpv * dt;
    // backpack: driven by the chest's forward acceleration (spine pitch * torso length + crouch)
    const g = gesture(cfg, tk);
    const e = new THREE.Euler().setFromQuaternion(g.q.spine!, 'XYZ');
    const z = Math.sin(e.x) * 0.45;
    const v = (z - prevZ) / dt;
    const acc = k > 2 ? (v - prevV) / dt : 0;
    prevZ = z;
    prevV = v;
    const wp2 = 11;
    const zeta = 0.35; // under-damped: it swings and settles
    pkv += (-wp2 * wp2 * pk - 2 * zeta * wp2 * pkv + acc * 1.6) * dt;
    pk += pkv * dt;
    if (k === memo.length) memo.push([hy, hyv, hp, hpv, ey, ep, pk, pkv, prevZ, prevV]);
  }
  return {hy, hp, ey, ep, pack: clamp(pk, -0.5, 0.5)};
};

// a repeating hop (anticipation crouch -> airborne -> landing squash). y of the pelvis, lift of the feet
const hopAt = (t: number, amp: number) => {
  if (amp <= 0) return {y: 0, feet: 0, squash: 1};
  const p = (t % 0.62) / 0.62;
  if (p < 0.2) {
    const a = Math.sin((Math.PI * p) / 0.2);
    return {y: -0.07 * a, feet: 0, squash: 1 - 0.16 * a}; // anticipation: squash down
  }
  if (p < 0.78) {
    const a = Math.sin((Math.PI * (p - 0.2)) / 0.58);
    const up = (p - 0.2) / 0.58 < 0.5 ? 1 : 0.4;
    return {y: amp * a, feet: amp * 0.85 * a, squash: 1 + 0.14 * a * up}; // stretch on the way up
  }
  const a = Math.sin((Math.PI * (p - 0.78)) / 0.22);
  return {y: -0.06 * a, feet: 0, squash: 1 - 0.2 * a}; // landing squash
};

export const motionAt = (cfg: MotionConfig, world: World, t: number): MotionState => {
  clipWin = cfg.calm?.clipSmooth ?? 0.3;
  const g = gesture(cfg, t);
  const st = stepsAt(cfg, t);
  const sp = springs(cfg, world, t);
  const X = cfg.exaggerate ?? 1;
  const Rg = {...RIG, ...(cfg.rig ?? {})};
  const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), st.yaw);
  const root = new THREE.Vector3(...cfg.at);
  const base = baseAt(cfg, t);
  const ref = refOf(cfg);
  const hop = hopAt(t, g.hop);

  // ---- life layer (always on): procedural breathing + weight shift, plus the idle clip's own motion, scaled by X
  const calm = cfg.calm ?? {};
  const breath = cfg.quiet ? 0 : Math.sin((2 * Math.PI * t) / (calm.breath ?? 3.4));
  const shift = cfg.quiet ? 0 : Math.sin((2 * Math.PI * t) / 6.1 + 0.7) * (calm.shift ?? 1);
  const stepping = Math.max(st.lift.L, st.lift.R) > 0;
  const life = (j: JointName) => {
    const idle = clipAtS(cfg.lib, cfg.idleClip ?? cfg.base?.[0]?.clip ?? '', t);
    if (!idle || !ref || cfg.quiet) return new THREE.Quaternion();
    return extrap(new THREE.Quaternion(), idle.q[j]!.clone().multiply(ref.q[j]!.clone().invert()), X);
  };
  const baseOff = base && ref ? base.pelvisOff.clone().sub(ref.pelvisOff).multiplyScalar(g.legsBase) : new THREE.Vector3();
  const pelvis = new THREE.Vector3(
    shift * 0.022 * X + (st.lift.L > 0 ? -0.035 : st.lift.R > 0 ? 0.035 : 0) + baseOff.x,
    Rg.pelvisY - 0.05 - 0.03 * X + g.crouch * 0.6 + breath * 0.004 * X - (stepping ? 0.02 : 0) + hop.y + baseOff.y,
    baseOff.z * 0.5,
  );

  // ---- look: head up to 45 deg on its own; the chest twists up to 25 deg more, the hips the rest (up to 25 deg)
  const lim = (v: number, m: number) => clamp(v, -m, m);
  const headYaw = lim(sp.hy, 45 * D);
  const chestYaw = lim(sp.hy - headYaw, 25 * D);
  const hipYaw = lim(sp.hy - headYaw - chestYaw, 25 * D);
  const headPitch = clamp(sp.hp, -25 * D, 35 * D); // looking down stays readable (the visor never disappears)
  const chestPitch = lim(sp.hp - headPitch, 8 * D);
  const lookOn = lookTarget(cfg, world, t) ? 1 : 0;

  const pelvisQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), hipYaw * lookOn).multiply(g.q.pelvis!).multiply(eul(0, shift * 3 * D * X, -shift * 2.2 * D * X, 'YXZ')).multiply(life('pelvis'));
  const spineQ = g.q.spine!.clone().multiply(eul(breath * 1.3 * D * X - chestPitch * lookOn, chestYaw * lookOn - shift * 3 * D * X, shift * 2.6 * D * X, 'YXZ')).multiply(life('spine'));
  const dr = cfg.quiet ? 0 : calm.drift ?? 1;
  const drift = eul(vnoise(t * 0.7, 3) * 2.2 * D * X * dr, vnoise(t * 0.5, 7) * 3 * D * X * dr, 0, 'YXZ');
  const look = eul(-headPitch, headYaw, 0, 'YXZ');
  const gEul = new THREE.Euler().setFromQuaternion(g.q.head!, 'YXZ');
  const headQ = g.q.head!.clone().slerp(look.multiply(eul(0, 0, gEul.z, 'YXZ')), lookOn * 0.9).multiply(drift).multiply(life('head'));

  // ---- world transforms needed by IK (root-local frame: x = the body's left, z = forward)
  const pelvisW = new THREE.Matrix4().compose(pelvis, pelvisQ, new THREE.Vector3(1, 1, 1));
  const spineW = pelvisW.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(spineQ));
  const toLocal = (wp: THREE.Vector3) => wp.clone().sub(root).applyQuaternion(yawQ.clone().invert());

  const joints: Joints = {pelvis: pelvisQ, spine: spineQ, head: headQ, wristL: g.wristL, wristR: g.wristR};

  // ---- legs: feet planted (IK), soles flat, knees forward; clip foot motion (jumps, steps) when legs come from it
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    if (isFree(cfg, t) && g.q.hipL) {
      joints[side === 'L' ? 'hipL' : 'hipR'] = g.q[side === 'L' ? 'hipL' : 'hipR']!;
      joints[side === 'L' ? 'kneeL' : 'kneeR'] = g.q[side === 'L' ? 'kneeL' : 'kneeR']!;
      joints[side === 'L' ? 'ankleL' : 'ankleR'] = new THREE.Quaternion();
      continue;
    }
    const hip = new THREE.Vector3(Rg.hipX * s, 0, 0).applyMatrix4(pelvisW);
    const f = st.feet[side];
    const fo = base && ref ? base.foot[side].clone().sub(ref.foot[side]).multiplyScalar(g.legsBase) : new THREE.Vector3();
    const ankle = toLocal(f.pos).add(new THREE.Vector3(fo.x * 0.5, Rg.ankleToSole + Math.max(0, fo.y) + hop.feet, fo.z * 0.5));
    const pole = new THREE.Vector3(Math.sin(f.yaw - st.yaw) + 0.04 * s, 0, Math.cos(f.yaw - st.yaw)); // knee points where the foot points
    const ik = twoBone(hip, ankle, Rg.thigh, Rg.shin, pole, -1);
    const parentQ = new THREE.Quaternion().setFromRotationMatrix(pelvisW);
    const hipQ = parentQ.clone().invert().multiply(ik.q);
    const kneeQ = eul(ik.hinge, 0, 0);
    const shinWorld = ik.q.clone().multiply(kneeQ);
    const footQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.yaw - st.yaw);
    joints[side === 'L' ? 'hipL' : 'hipR'] = hipQ;
    joints[side === 'L' ? 'kneeL' : 'kneeR'] = kneeQ;
    joints[side === 'L' ? 'ankleL' : 'ankleR'] = shinWorld.clone().invert().multiply(footQ);
  }

  // ---- arms: gesture (or clip), or IK onto the lever grip while gripping
  const grip = leverGrip(cfg, g.lever);
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    const sh = (side === 'L' ? 'shoulderL' : 'shoulderR') as JointName;
    const el = (side === 'L' ? 'elbowL' : 'elbowR') as JointName;
    // grip weight from the latest grip key of this hand that has started (on: ramps in over 0.25 s; off: out over 0.2 s)
    let w = 0;
    for (const k of cfg.grip ?? []) {
      if (k.hand !== side || t < k.t - (k.on ? 0.25 : 0)) continue;
      w = k.on ? smooth((t - (k.t - 0.25)) / 0.25) : 1 - smooth((t - k.t) / 0.2);
    }
    let shQ = g.q[sh]!;
    let elQ = g.q[el]!;
    // pose reach targets (hand to chin, head, hips...): IK, blended in/out with the pose
    {
      const ar = side === 'L' ? 'armL' : 'armR';
      const tgt = (p: Pose) => {
        const a = p[ar];
        if (a?.reach) return new THREE.Vector3(...a.reach);
        if (a?.reachHead) {
          const hm = spineW.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(0, Rg.neckY, 0), headQ, new THREE.Vector3(1, 1, 1))).multiply(new THREE.Matrix4().makeTranslation(0, Rg.headC + 0.02, 0));
          return new THREE.Vector3(...a.reachHead).applyMatrix4(hm);
        }
        return null;
      };
      const ta = tgt(g.pa);
      const tb = tgt(g.pb);
      const rw = (ta ? 1 - g.w : 0) + (tb ? g.w : 0);
      if (rw > 0.001) {
        const T = ta && tb ? ta.clone().lerp(tb, g.w) : (ta ?? tb)!;
        const pl = (tb && g.w >= 0.5 ? g.pb[ar]?.pole : g.pa[ar]?.pole) ?? [0.7 * s, -0.4, -0.5];
        const S = new THREE.Vector3(Rg.shoulderX * s, Rg.shoulderY + g.shrug * 0.07, 0).applyMatrix4(spineW);
        const ik = twoBone(S, T, Rg.upper, Rg.fore, new THREE.Vector3(...pl), 1);
        const parentQ = new THREE.Quaternion().setFromRotationMatrix(spineW);
        shQ = shQ.clone().slerp(parentQ.clone().invert().multiply(ik.q), rw);
        elQ = elQ.clone().slerp(eul(-ik.hinge, 0, 0), rw);
      }
    }
    if (w > 0.001 && grip) {
      const S = new THREE.Vector3(Rg.shoulderX * s, Rg.shoulderY + g.shrug * 0.07, 0).applyMatrix4(spineW);
      const T = toLocal(grip).add(new THREE.Vector3(0, 0.035, -0.02));
      const pole = new THREE.Vector3(0.6 * s, -0.5, -0.6);
      const ik = twoBone(S, T, Rg.upper, Rg.fore, pole, 1);
      const parentQ = new THREE.Quaternion().setFromRotationMatrix(spineW);
      const ikSh = parentQ.clone().invert().multiply(ik.q);
      const ikEl = eul(-ik.hinge, 0, 0);
      shQ = shQ.clone().slerp(ikSh, w);
      elQ = elQ.clone().slerp(ikEl, w);
    }
    joints[sh] = shQ;
    joints[el] = elQ;
  }
  joints.pack = cfg.quiet ? new THREE.Quaternion() : eul(sp.pack, 0, 0);

  // ---- face: cross-fade, eyes toward the look target, blinks (every 2.5-4.5 s, and on a change of expression)
  let blink = 0;
  for (let b = 0.9, i = 0; b < t + 0.2; i++, b += 2.5 + hash(i) * 2) blink = Math.max(blink, 1 - Math.abs(t - b) / 0.08);
  const changeAt = keyBlend(cfg.keys, t);
  if (changeAt.a.pose !== changeAt.b.pose && cfg.poses[changeAt.a.pose]?.face !== cfg.poses[changeAt.b.pose]?.face) blink = Math.max(blink, 1 - Math.abs(changeAt.x - 0.5) / 0.18);
  const turned = headYaw + chestYaw + hipYaw;
  const live: LiveFace = {a: g.face[0] as Face, b: g.face[1] as Face, u: g.face[2], look: [clamp((sp.ey - turned) * 90, -22, 22), clamp(-(sp.ep - headPitch - chestPitch) * 80, -14, 14)], blink: clamp(blink, 0, 1)};

  return {joints, pelvisPos: [pelvis.x, pelvis.y, pelvis.z], rootPos: [root.x, root.y, root.z], rootYaw: st.yaw, live, lever: g.lever, thumbs: g.thumbs, shoulderLift: [g.shrug * 0.07, g.shrug * 0.07], hands: g.hands, squash: g.squash * hop.squash};
};
