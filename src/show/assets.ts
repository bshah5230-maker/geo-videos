// Load the CC0 characters + animation clips once, retarget every clip onto every body type.
import {useEffect, useState} from 'react';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkinned} from 'three/addons/utils/SkeletonUtils.js';
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js';
import {continueRender, delayRender, staticFile} from 'remotion';
import {captureSource, retargetClip} from './retarget';

export const BODIES = [
  'men_Beach',
  'men_Casual',
  'men_Casual2',
  'men_Punk',
  'men_Spacesuit',
  'men_Suit',
  'men_Worker',
  'women_Casual',
  'women_Punk',
  'women_Worker',
  'women_Formal',
  'women_SciFi',
] as const;
export type BodyId = (typeof BODIES)[number];
export const CLIPS = ['Idle_Loop', 'Idle_FoldArms_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Roll', 'Death01', 'Dance_Loop', 'Yes', 'Walk_Loop'] as const;
export type ClipId = (typeof CLIPS)[number];

export interface BodyTemplate {
  scene: THREE.Object3D;
  clips: Record<string, THREE.AnimationClip>;
}
export type Library = Record<string, BodyTemplate>;

let cache: Promise<Library> | null = null;

const loadLibrary = async (bodies: readonly string[]): Promise<Library> => {
  const loader = new GLTFLoader();
  const base = 'assets/cc0/quaternius/';
  const src = await loader.loadAsync(staticFile(base + 'ual_clips.glb'));
  const rig = captureSource(src.scene);
  const wanted = src.animations.filter((a) => (CLIPS as readonly string[]).includes(a.name));
  const lib: Library = {};
  for (const id of bodies) {
    const g = await loader.loadAsync(staticFile(`${base}${id}.glb`));
    const scene = g.scene;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        // Smooth shading: weld the faceted low-poly mesh and rebuild normals (softer, less "game").
        const g0 = m.geometry.clone();
        g0.deleteAttribute('normal');
        const g1 = mergeVertices(g0, 1e-4);
        g1.computeVertexNormals();
        m.geometry = g1;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    const clips: Record<string, THREE.AnimationClip> = {};
    for (const c of wanted) clips[c.name] = retargetClip(rig, c, scene);
    lib[id] = {scene, clips};
  }
  return lib;
};

export const useLibrary = (bodies: readonly string[] = BODIES): Library | null => {
  const [lib, setLib] = useState<Library | null>(null);
  const [handle] = useState(() => delayRender('load + retarget characters', {timeoutInMilliseconds: 120000}));
  useEffect(() => {
    if (!cache) cache = loadLibrary(bodies);
    cache
      .then((l) => {
        setLib(l);
        continueRender(handle);
      })
      .catch((e) => {
        console.error(e);
        throw e;
      });
  }, [bodies, handle]);
  return lib;
};

export interface ClipWeight {
  clip: ClipId;
  time: number; // seconds into the clip (looping handled by caller)
  weight: number;
}

// One athlete = a skinned clone + its own mixer. Posing is explicit per frame (deterministic).
export class AthleteRig {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Record<string, THREE.AnimationAction> = {};
  bones: Record<string, THREE.Object3D> = {};
  constructor(t: BodyTemplate) {
    this.root = cloneSkinned(t.scene);
    this.mixer = new THREE.AnimationMixer(this.root);
    for (const [name, clip] of Object.entries(t.clips)) {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.setEffectiveWeight(0);
      this.actions[name] = a;
    }
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o;
    });
  }
  pose(layers: ClipWeight[]) {
    for (const a of Object.values(this.actions)) a.setEffectiveWeight(0);
    const total = layers.reduce((s, l) => s + l.weight, 0) || 1;
    for (const l of layers) {
      const a = this.actions[l.clip];
      if (!a) continue;
      a.enabled = true;
      a.setEffectiveWeight(l.weight / total);
      a.time = Math.max(0, Math.min(a.getClip().duration, l.time));
    }
    this.mixer.update(0);
  }
}
