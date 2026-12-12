// Retarget Quaternius Universal Animation Library clips (65-bone universal rig) onto the
// Quaternius Ultimate Modular characters (49-bone rig). Both rest in a T-pose at ~1.6 m, so
// each bone's world-space rotation change from rest is transferred and converted back to the
// target's local space. Done once at load; playback is then plain, deterministic three.js.
import * as THREE from 'three';

const PAIRS: [string, string][] = [
  ['Hips', 'pelvis'],
  ['Abdomen', 'spine_01'],
  ['Torso', 'spine_02'],
  ['Chest', 'spine_03'],
  ['Neck', 'neck_01'],
  ['Head', 'Head'],
  ['Shoulder.L', 'clavicle_l'],
  ['UpperArm.L', 'upperarm_l'],
  ['LowerArm.L', 'lowerarm_l'],
  ['Hand.L', 'hand_l'],
  ['Shoulder.R', 'clavicle_r'],
  ['UpperArm.R', 'upperarm_r'],
  ['LowerArm.R', 'lowerarm_r'],
  ['Hand.R', 'hand_r'],
  ['UpperLeg.L', 'thigh_l'],
  ['LowerLeg.L', 'calf_l'],
  ['Foot.L', 'foot_l'],
  ['UpperLeg.R', 'thigh_r'],
  ['LowerLeg.R', 'calf_r'],
  ['Foot.R', 'foot_r'],
];
const S = (n: string) => THREE.PropertyBinding.sanitizeNodeName(n);

export interface SourceRig {
  root: THREE.Object3D;
  restQ: Map<string, THREE.Quaternion>; // world rotations at rest, by source bone name
  hipRest: THREE.Vector3;
}

// Capture the source rig's rest pose ONCE, before any clip has played on it.
export const captureSource = (root: THREE.Object3D): SourceRig => {
  root.updateMatrixWorld(true);
  const restQ = new Map<string, THREE.Quaternion>();
  for (const [, s] of PAIRS) {
    const o = root.getObjectByName(S(s));
    if (o) restQ.set(o.name, o.getWorldQuaternion(new THREE.Quaternion()));
  }
  const hips = root.getObjectByName(S('pelvis'))!;
  return {root, restQ, hipRest: hips.getWorldPosition(new THREE.Vector3())};
};

export const retargetClip = (src: SourceRig, clip: THREE.AnimationClip, tgtRoot: THREE.Object3D, fps = 30): THREE.AnimationClip => {
  const srcRoot = src.root;
  tgtRoot.updateMatrixWorld(true);
  const pairs = PAIRS.map(([t, s]) => ({t: tgtRoot.getObjectByName(S(t)), s: srcRoot.getObjectByName(S(s))})).filter(
    (p): p is {t: THREE.Object3D; s: THREE.Object3D} => !!p.t && !!p.s,
  );
  // Rest (bind) world rotations, taken before any animation is applied.
  const q = () => new THREE.Quaternion();
  const restS = new Map(pairs.map((p) => [p.s, src.restQ.get(p.s.name)!.clone()]));
  const restT = new Map(pairs.map((p) => [p.t, p.t.getWorldQuaternion(q())]));
  const tgtParentRest = new Map(pairs.map((p) => [p.t, p.t.parent!.getWorldQuaternion(q())]));
  const mapped = new Set(pairs.map((p) => p.t));
  const srcHips = pairs.find((p) => p.t.name === S('Hips'))!.s;
  const tgtHips = pairs.find((p) => p.t.name === S('Hips'))!.t;
  const srcHipRest = src.hipRest.clone();
  const tgtHipRest = tgtHips.getWorldPosition(new THREE.Vector3());
  const hipScale = tgtHipRest.y / Math.max(0.01, srcHipRest.y);
  // Order target bones parents-first.
  const order: {t: THREE.Object3D; s: THREE.Object3D}[] = [];
  tgtRoot.traverse((o) => {
    const p = pairs.find((x) => x.t === o);
    if (p) order.push(p);
  });

  const mixer = new THREE.AnimationMixer(srcRoot);
  mixer.clipAction(clip).play();
  const n = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(n);
  const quats = new Map(order.map((p) => [p.t, new Float32Array(n * 4)]));
  const hipPos = new Float32Array(n * 3);
  const worldNow = new Map<THREE.Object3D, THREE.Quaternion>();
  const tmp = q();
  const inv = q();
  const parentInv = new THREE.Matrix4();
  for (let f = 0; f < n; f++) {
    const t = Math.min(clip.duration, f / fps);
    times[f] = t;
    mixer.setTime(t);
    srcRoot.updateMatrixWorld(true);
    worldNow.clear();
    for (const p of order) {
      const srcW = p.s.getWorldQuaternion(q());
      const delta = srcW.multiply(inv.copy(restS.get(p.s)!).invert());
      const tgtW = delta.multiply(restT.get(p.t)!);
      worldNow.set(p.t, tgtW);
      const parentW = mapped.has(p.t.parent!) ? worldNow.get(p.t.parent!)! : tgtParentRest.get(p.t)!;
      const local = tmp.copy(parentW).invert().multiply(tgtW);
      quats.get(p.t)!.set([local.x, local.y, local.z, local.w], f * 4);
    }
    // Hips: keep the vertical bounce (scaled to the target's leg length), drop travel.
    const sp = srcHips.getWorldPosition(new THREE.Vector3());
    const world = new THREE.Vector3(tgtHipRest.x, tgtHipRest.y + (sp.y - srcHipRest.y) * hipScale, tgtHipRest.z);
    parentInv.copy(tgtHips.parent!.matrixWorld).invert();
    world.applyMatrix4(parentInv);
    hipPos.set([world.x, world.y, world.z], f * 3);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(srcRoot);
  const tracks: THREE.KeyframeTrack[] = order.map((p) => new THREE.QuaternionKeyframeTrack(`${p.t.name}.quaternion`, times, quats.get(p.t)!));
  tracks.push(new THREE.VectorKeyframeTrack(`${tgtHips.name}.position`, times, hipPos));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
};
