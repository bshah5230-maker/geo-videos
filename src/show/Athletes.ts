// Turn a CC0 body into a show athlete: recoloured kit, bib number on the chest, accessories,
// kid/senior proportions. Bibs and glasses follow their bone every frame (deterministic).
import * as THREE from 'three';
import {AthleteRig, Library} from './assets';
import type {ShowRacer} from './types';
import {canvasTex} from './Stadium';

// Which materials of each body are the top / bottom / shoes / hair.
const ROLES: Record<string, {top?: string[]; bottom?: string[]; shoes?: string[]; hair?: string[]; accent?: string[]}> = {
  men_Beach: {top: ['LightBrown'], bottom: ['Red_Dark'], accent: ['White'], hair: ['Hair']},
  men_Casual: {top: ['Purple'], bottom: ['LightBlue'], accent: ['White'], hair: ['Hair']},
  men_Casual2: {top: ['LightBrown'], bottom: ['LightBlue'], shoes: ['Red_Dark'], accent: ['White'], hair: ['Hair']},
  men_Punk: {top: ['Black'], bottom: ['LightBlue'], accent: ['Red', 'Red_Dark']},
  men_Spacesuit: {top: ['SciFi_Main', 'SciFi_MainDark'], bottom: ['Grey'], accent: ['SciFi_Light_Accent'], shoes: ['SciFi_Light']},
  men_Suit: {top: ['Suit'], bottom: ['Black'], hair: ['Hair']},
  men_Worker: {top: ['Worker_Vest', 'Worker_Yellow'], bottom: ['LightBrown'], shoes: ['Black'], hair: ['Brown', 'Brown2', 'Moustache']},
  women_Casual: {top: ['White'], bottom: ['Orange'], hair: ['Hair_Blond', 'Hair_Brown']},
  women_Punk: {top: ['Pink'], bottom: ['Black'], hair: ['Hair_Brown']},
  women_Worker: {top: ['Worker_Vest', 'Worker_Yellow'], bottom: ['White']},
  women_Formal: {top: ['LimeGreen'], bottom: ['Red'], accent: ['Gold']},
  women_SciFi: {top: ['LightBlue', 'Blue'], bottom: ['Black'], accent: ['Metal'], hair: ['Hair_Black']},
};

export interface Athlete {
  racer: ShowRacer;
  rig: AthleteRig;
  bib: THREE.Mesh;
  glasses: THREE.Group | null;
  chest: THREE.Object3D;
  head: THREE.Object3D;
  chestRest: THREE.Quaternion; // chest world rotation at rest, relative to the body root
  headRest: THREE.Quaternion;
}

const bibTexture = (bib: string, accent: string) =>
  canvasTex(256, 200, (g) => {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 200);
    g.fillStyle = accent;
    g.fillRect(0, 0, 256, 34);
    g.fillStyle = '#111111';
    g.font = 'bold 120px "DejaVu Sans", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(`#${bib}`, 128, 122);
  });

export const makeAthlete = (lib: Library, r: ShowRacer): Athlete => {
  const rig = new AthleteRig(lib[r.body]);
  const roles = ROLES[r.body] ?? {};
  const paint = (names: string[] | undefined, color: string | undefined, extra: Partial<THREE.MeshStandardMaterial> = {}) => {
    if (!names || !color) return;
    rig.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const out = mats.map((mat) => {
        if (!names.includes(mat.name)) return mat;
        const c = (mat as THREE.MeshStandardMaterial).clone();
        c.color = new THREE.Color(color);
        Object.assign(c, extra);
        return c;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    });
  };
  paint(roles.top, r.colors.top, {roughness: 0.55});
  paint(roles.bottom, r.colors.bottom, {roughness: 0.6});
  paint(roles.shoes, r.colors.shoes);
  paint(roles.accent, r.colors.accent ?? '#ffffff');
  paint(roles.hair, r.colors.hair);
  if (r.kind === 'cyborg') paint(roles.top, r.colors.top, {metalness: 0.75, roughness: 0.25});
  // Soften all skin/cloth a little (less plastic).
  rig.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const s = mat as THREE.MeshStandardMaterial;
      if (s.metalness !== undefined && r.kind !== 'cyborg') s.metalness = Math.min(s.metalness, 0.05);
    }
  });
  const s = r.scale ?? 1;
  rig.root.scale.setScalar(s);
  const B = (n: string) => rig.bones[THREE.PropertyBinding.sanitizeNodeName(n)];
  const chest = B('Chest');
  const head = B('Head');
  if (r.headScale && head) head.scale.setScalar(r.headScale);
  rig.root.updateMatrixWorld(true);
  const rootQ = rig.root.getWorldQuaternion(new THREE.Quaternion());
  const rel = (o: THREE.Object3D) => rootQ.clone().invert().multiply(o.getWorldQuaternion(new THREE.Quaternion()));
  const bib = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.155),
    new THREE.MeshStandardMaterial({map: bibTexture(r.bib, r.colors.accent ?? r.colors.top), roughness: 0.7, side: THREE.DoubleSide}),
  );
  bib.castShadow = false;
  let glasses: THREE.Group | null = null;
  if (r.glasses) {
    glasses = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({color: '#1a1a1a', metalness: 0.3, roughness: 0.3});
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 8, 20), mat);
      ring.position.set(sx * 0.038, 0, 0);
      glasses.add(ring);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.006, 0.006), mat);
    glasses.add(bridge);
  }
  return {racer: r, rig, bib, glasses, chest, head, chestRest: rel(chest), headRest: rel(head)};
};

// Place the athlete and its attachments for this frame.
export const poseAthlete = (a: Athlete, pos: THREE.Vector3, yaw: number, layers: Parameters<AthleteRig['pose']>[0], extraPitch = 0) => {
  const {rig} = a;
  rig.root.position.copy(pos);
  rig.root.rotation.set(extraPitch, yaw, 0);
  rig.pose(layers);
  rig.root.updateMatrixWorld(true);
  const s = a.racer.scale ?? 1;
  const rootQ = rig.root.getWorldQuaternion(new THREE.Quaternion());
  const attach = (bone: THREE.Object3D, rest: THREE.Quaternion, obj: THREE.Object3D, fwd: number, up: number) => {
    const bw = bone.getWorldQuaternion(new THREE.Quaternion());
    // bone's rotation change since rest, applied to a frame that faces the body's front (+Z)
    const delta = bw.multiply(rootQ.clone().multiply(rest).invert());
    const q = delta.multiply(rootQ);
    obj.quaternion.copy(q);
    const p = bone.getWorldPosition(new THREE.Vector3());
    p.add(new THREE.Vector3(0, up * s, fwd * s).applyQuaternion(q));
    obj.position.copy(p);
  };
  attach(a.chest, a.chestRest, a.bib, 0.165, 0.0);
  if (a.glasses) attach(a.head, a.headRest, a.glasses, 0.13 * (a.racer.headScale ?? 1), 0.075 * (a.racer.headScale ?? 1));
};
