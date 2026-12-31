// SoftScene: a "3D animated film" look for any props-built scene. No outlines, no cel shading.
// Physical materials (clearcoat, sheen, glass), a warm low sun with soft shadows, sky light and sky reflections
// (an environment made from the sky itself), ambient occlusion for contact shadows, depth of field, bloom, haze.
// Everything comes from props: rounded boxes, spheres, capsules, cylinders, cones, tori, height fields, text labels and
// instanced scatters (grass, flowers, stones).
import React, {useEffect, useMemo, useState} from 'react';
import {ThreeCanvas} from '@remotion/three';
import {continueRender, delayRender, useCurrentFrame, type CalculateMetadataFunction} from 'remotion';
import * as THREE from 'three';
import {useFrame, useThree} from '@react-three/fiber';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {Bloom, DepthOfField, EffectComposer, N8AO, Vignette} from '@react-three/postprocessing';

type V3 = [number, number, number];
export type SoftMat = {
  color?: string; rough?: number; metal?: number; clearcoat?: number; clearcoatRough?: number; sheen?: number; sheenColor?: string; sheenRough?: number;
  transmission?: number; thickness?: number; ior?: number; emissive?: string; glow?: number; opacity?: number; env?: number; attColor?: string; attDist?: number;
};
export type SoftObj = {
  kind: 'rbox' | 'sphere' | 'capsule' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'heightfield' | 'label' | 'inst' | 'pic';
  pic?: string; order?: number; toneMapped?: boolean;   // pic: a flat picture layer (data or file URL), drawn unlit
  pos?: V3; rot?: V3; scale?: number | V3; size?: number[]; mat?: SoftMat; shadow?: boolean; recv?: boolean;
  m?: number[];   // optional full world matrix (16 numbers, row by row); overrides pos / rot / scale
  // heightfield: size [w, d], n [nx, nz], h = heights row by row (nz+1 rows of nx+1), optional vertex colours c (hex per vertex)
  n?: [number, number]; h?: number[]; c?: string[];
  // label: a text on a rounded plate
  text?: string; textColor?: string; plate?: string;
  // inst: one shape repeated: item = the shape, at = [x, y, z, rx, ry, rz, s] per copy, colors = optional colour per copy
  item?: SoftObj; at?: number[][]; colors?: string[];
};
export type SoftProps = {
  w: number; h: number; seconds?: number; fps?: number;
  cam: {pos: V3; target: V3; fov: number; focus?: number; bokeh?: number};
  sky: {top: string; mid: string; bottom: string; sunGlow?: string};
  sun: {dir: V3; color: string; i: number; size?: number; box?: number};
  hemi?: {sky: string; ground: string; i: number};
  fills?: {pos: V3; color: string; i: number; dist?: number}[];
  fog?: {color: string; near: number; far: number};
  post?: {off?: boolean; ao?: number; aoRadius?: number; bloom?: number; bloomThreshold?: number; vignette?: number; dof?: boolean};
  exposure?: number;
  objects: SoftObj[];
  fast?: boolean;
};
const geoOf = (o: SoftObj): THREE.BufferGeometry => {
  const s = o.size ?? [];
  switch (o.kind) {
    case 'rbox': return new RoundedBoxGeometry(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1, 6, s[3] ?? 0.1);
    case 'sphere': return new THREE.SphereGeometry(s[0] ?? 0.5, 48, 32, 0, Math.PI * 2, s[1] ?? 0, s[2] ?? Math.PI);
    case 'capsule': return new THREE.CapsuleGeometry(s[0] ?? 0.2, s[1] ?? 0.5, 12, 24);
    case 'cylinder': return new THREE.CylinderGeometry(s[0] ?? 0.5, s[1] ?? s[0] ?? 0.5, s[2] ?? 1, 40);
    case 'cone': return new THREE.ConeGeometry(s[0] ?? 0.5, s[1] ?? 1, 40);
    case 'torus': return new THREE.TorusGeometry(s[0] ?? 0.5, s[1] ?? 0.1, 20, 64, s[2] ?? Math.PI * 2);
    case 'plane': return new THREE.PlaneGeometry(s[0] ?? 1, s[1] ?? 1);
    case 'heightfield': {
      const [nx, nz] = o.n ?? [1, 1]; const g = new THREE.PlaneGeometry(s[0] ?? 10, s[1] ?? 10, nx, nz); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setY(i, o.h?.[i] ?? 0);
      if (o.c) {
        const col = new Float32Array(p.count * 3); const c = new THREE.Color();
        for (let i = 0; i < p.count; i++) { c.set(o.c[i] ?? '#7ab060'); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      g.computeVertexNormals(); return g;
    }
    default: return new THREE.BoxGeometry(0.1, 0.1, 0.1);
  }
};
const FastCtx = React.createContext(false);
const Mat: React.FC<{m?: SoftMat; vc?: boolean; map?: THREE.Texture}> = ({m = {}, vc, map}) => React.useContext(FastCtx) ? (
  <meshStandardMaterial color={vc ? '#ffffff' : (m.color ?? '#cccccc')} vertexColors={!!vc} roughness={m.rough ?? 0.55} metalness={m.metal ?? 0}
    emissive={m.emissive ?? (m.glow ? (m.color ?? '#ffffff') : '#000000')} emissiveIntensity={m.glow ?? 1} transparent={(m.opacity ?? 1) < 1} opacity={m.opacity ?? 1} envMapIntensity={m.env ?? 1} />
) : (
  <meshPhysicalMaterial color={vc ? '#ffffff' : (m.color ?? '#cccccc')} vertexColors={!!vc} map={map ?? null} roughness={m.rough ?? 0.55} metalness={m.metal ?? 0}
    clearcoat={m.clearcoat ?? 0} clearcoatRoughness={m.clearcoatRough ?? 0.15} sheen={m.sheen ?? 0} sheenColor={m.sheenColor ?? '#ffffff'} sheenRoughness={m.sheenRough ?? 0.5}
    transmission={m.transmission ?? 0} thickness={m.thickness ?? 0} ior={m.ior ?? 1.45} attenuationColor={m.attColor ?? '#ffffff'} attenuationDistance={m.attDist ?? Infinity}
    emissive={m.emissive ?? (m.glow ? (m.color ?? '#ffffff') : '#000000')} emissiveIntensity={m.glow ?? 1} transparent={(m.opacity ?? 1) < 1} opacity={m.opacity ?? 1}
    envMapIntensity={m.env ?? 1} />
);
const labelTex = (text: string, color: string, plate: string) => {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g = c.getContext('2d')!;
  g.fillStyle = plate; g.beginPath(); g.roundRect(8, 8, 240, 240, 60); g.fill();
  g.fillStyle = color; g.font = 'bold 150px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 138);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
};
const ObjMesh: React.FC<{o: SoftObj}> = ({o}) => {
  const geo = useMemo(() => (o.kind === 'inst' || o.kind === 'label' ? null : geoOf(o)), [o]);
  const sc = typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] as V3 : (o.scale ?? [1, 1, 1]);
  if (o.kind === 'label') {
    const tex = labelTex(o.text ?? '', o.textColor ?? '#ffffff', o.plate ?? '#00000000');
    return <mesh ref={(me: THREE.Mesh | null) => { if (me && o.m) { me.matrixAutoUpdate = false; me.matrix.set(...(o.m as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number])); me.matrixWorldNeedsUpdate = true; } }} position={o.m ? undefined : o.pos} rotation={o.m ? undefined : o.rot} scale={o.m ? undefined : sc}><planeGeometry args={[o.size?.[0] ?? 0.2, o.size?.[0] ?? 0.2]} /><meshPhysicalMaterial map={tex} transparent roughness={0.4} clearcoat={0.5} /></mesh>;
  }
  if (o.kind === 'inst' && o.item) return <Inst o={o} />;
  if (o.kind === 'pic' && o.pic) return <PicMesh o={o} />;
  const setM = (me: THREE.Mesh | null) => {
    if (!me || !o.m) return; me.matrixAutoUpdate = false; me.matrix.set(...(o.m as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number])); me.matrixWorldNeedsUpdate = true;
  };
  return (
    <mesh ref={setM} geometry={geo!} position={o.m ? undefined : o.pos} rotation={o.m ? undefined : o.rot} scale={o.m ? undefined : sc} castShadow={o.shadow ?? true} receiveShadow={o.recv ?? true}>
      <Mat m={o.mat} vc={!!o.c} />
    </mesh>
  );
};
const Inst: React.FC<{o: SoftObj}> = ({o}) => {
  const geo = useMemo(() => geoOf(o.item!), [o]);
  const mesh = useMemo(() => {
    const at = o.at ?? []; const mat = new THREE.MeshPhysicalMaterial({color: o.colors ? '#ffffff' : (o.item!.mat?.color ?? '#7ab060'), roughness: o.item!.mat?.rough ?? 0.7, sheen: o.item!.mat?.sheen ?? 0, sheenColor: new THREE.Color(o.item!.mat?.sheenColor ?? '#ffffff')});
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, at.length)); const m4 = new THREE.Matrix4(); const q = new THREE.Quaternion(); const e = new THREE.Euler(); const c = new THREE.Color();
    at.forEach((a, i) => {
      e.set(a[3] ?? 0, a[4] ?? 0, a[5] ?? 0); q.setFromEuler(e); const s = a[6] ?? 1;
      m4.compose(new THREE.Vector3(a[0], a[1], a[2]), q, new THREE.Vector3(s, s * (a[7] ?? 1), s)); im.setMatrixAt(i, m4);
      if (o.colors) { c.set(o.colors[i % o.colors.length]); im.setColorAt(i, c); }
    });
    im.castShadow = o.shadow ?? false; im.receiveShadow = true; return im;
  }, [o, geo]);
  return <primitive object={mesh} />;
};
// the sky: a gradient dome with a warm glow around the sun; also turned into the environment for reflections
const skyMat = (sky: SoftProps['sky'], sunDir: V3) => new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: {top: {value: new THREE.Color(sky.top)}, mid: {value: new THREE.Color(sky.mid)}, bot: {value: new THREE.Color(sky.bottom)}, glow: {value: new THREE.Color(sky.sunGlow ?? '#ffd27a')}, sd: {value: new THREE.Vector3(...sunDir).normalize()}},
  vertexShader: 'varying vec3 vd; void main(){ vd = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 glow; uniform vec3 sd; varying vec3 vd;
    void main(){ float h = vd.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bot, smoothstep(0.0, -0.25, h));
      float s = max(dot(normalize(vd), -sd), 0.0); c += glow * (pow(s, 6.0) * 0.55 + pow(s, 60.0) * 1.2); gl_FragColor = vec4(c, 1.0); }`,
});
const SkyAndEnv: React.FC<{p: SoftProps; onReady: () => void}> = ({p, onReady}) => {
  const {gl, scene} = useThree();
  const mat = useMemo(() => skyMat(p.sky, p.sun.dir), [p]);
  useEffect(() => {
    const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 64, 32), skyMat(p.sky, p.sun.dir)));
    const pm = new THREE.PMREMGenerator(gl); const env = pm.fromScene(es, 0.02).texture; scene.environment = env; scene.environmentIntensity = 0.9;
    onReady();
    return () => { pm.dispose(); };
  }, [gl, scene, p, onReady]);
  return <mesh material={mat} renderOrder={-1}><sphereGeometry args={[900, 64, 32]} /></mesh>;
};
const Settle: React.FC<{go: boolean; done: () => void}> = ({go, done}) => {
  const {advance} = useThree(); const n = React.useRef(0); const fired = React.useRef(false);
  useFrame(() => { if (go) n.current += 1; });
  useEffect(() => { if (!go) return; let k = 0; const t = setInterval(() => { advance(performance.now()); k += 1;
    if (k >= 8 && !fired.current) { fired.current = true; clearInterval(t); done(); } }, 80); return () => clearInterval(t); }, [go, advance, done]);
  return null;
};
const CamSet: React.FC<{c: SoftProps['cam']}> = ({c}) => {
  const {camera} = useThree();
  useEffect(() => { camera.position.set(...c.pos); (camera as THREE.PerspectiveCamera).fov = c.fov; (camera as THREE.PerspectiveCamera).far = 2000; camera.lookAt(...c.target); camera.updateProjectionMatrix(); }, [camera, c]);
  return null;
};
// a flat picture layer (far scenery painted with its light and haze), drawn unlit
const PicMesh: React.FC<{o: SoftObj}> = ({o}) => {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => { const h = delayRender('layer'); new THREE.TextureLoader().load(o.pic!, (t) => { t.colorSpace = THREE.SRGBColorSpace; setTex(t); continueRender(h); }, undefined, () => continueRender(h)); }, [o.pic]);
  const setM = (me: THREE.Mesh | null) => { if (!me || !o.m) return; me.matrixAutoUpdate = false; me.matrix.set(...(o.m as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number])); me.matrixWorldNeedsUpdate = true; };
  if (!tex) return null;
  return <mesh ref={setM} renderOrder={o.order ?? 0}><planeGeometry args={[o.size?.[0] ?? 1, o.size?.[1] ?? 1]} /><meshBasicMaterial map={tex} transparent depthWrite={false} fog={false} toneMapped={o.toneMapped ?? false} opacity={o.mat?.opacity ?? 1} /></mesh>;
};
export const SoftScene: React.FC<SoftProps> = (p) => {
  useCurrentFrame();
  const [handle] = useState(() => delayRender('soft env'));
  const [envOk, setEnvOk] = useState(false);
  const ready = React.useCallback(() => setEnvOk(true), []);
  const done = React.useCallback(() => continueRender(handle), [handle]);
  const sd = new THREE.Vector3(...p.sun.dir).normalize(); const box = p.sun.box ?? 18;
  const sunPos = sd.clone().multiplyScalar(-40).add(new THREE.Vector3(...p.cam.target));
  const focus = p.cam.focus ?? new THREE.Vector3(...p.cam.pos).distanceTo(new THREE.Vector3(...p.cam.target));
  const fast = !!p.fast; const smap = fast ? 2048 : 4096;
  return (
    <FastCtx.Provider value={fast}>
    <ThreeCanvas width={p.w} height={p.h} shadows={{type: THREE.PCFSoftShadowMap}} gl={{antialias: false, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: p.exposure ?? 1.0, preserveDrawingBuffer: true}} camera={{fov: p.cam.fov, position: p.cam.pos, near: 0.05, far: 2000}}>
      <CamSet c={p.cam} />
      {p.fog && <fog attach="fog" args={[p.fog.color, p.fog.near, p.fog.far]} />}
      <SkyAndEnv p={p} onReady={ready} />
      <Settle go={envOk} done={done} />
      {p.hemi && <hemisphereLight args={[p.hemi.sky, p.hemi.ground, p.hemi.i]} />}
      <directionalLight position={sunPos.toArray()} color={p.sun.color} intensity={p.sun.i} castShadow
        shadow-mapSize-width={smap} shadow-mapSize-height={smap} shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-radius={p.sun.size ?? 4}
        shadow-camera-left={-box} shadow-camera-right={box} shadow-camera-top={box} shadow-camera-bottom={-box} shadow-camera-near={1} shadow-camera-far={120}
        target-position={p.cam.target} />
      {(p.fills ?? []).map((f, i) => <pointLight key={i} position={f.pos} color={f.color} intensity={f.i} distance={f.dist ?? 0} decay={2} />)}
      {p.objects.map((o, i) => <ObjMesh key={i} o={o} />)}
      {p.post?.off ? null : <EffectComposer multisampling={fast ? 0 : 4} enableNormalPass={false}>
        {fast ? <></> : <N8AO aoRadius={p.post?.aoRadius ?? 0.8} intensity={p.post?.ao ?? 3} distanceFalloff={0.6} quality="ultra" halfRes={false} />}
        {p.post?.dof === false || fast ? <></> : <DepthOfField focusDistance={0} focalLength={0} worldFocusDistance={focus} worldFocusRange={Math.max(4, focus * 0.9)} bokehScale={p.cam.bokeh ?? 4} />}
        <Bloom intensity={p.post?.bloom ?? 0.6} luminanceThreshold={p.post?.bloomThreshold ?? 0.85} luminanceSmoothing={0.2} mipmapBlur />
        <Vignette darkness={p.post?.vignette ?? 0.35} offset={0.3} />
      </EffectComposer>}
    </ThreeCanvas>
    </FastCtx.Provider>
  );
};
export const calculateSoftMetadata: CalculateMetadataFunction<SoftProps> = ({props}) => ({width: props.w, height: props.h, durationInFrames: Math.max(1, Math.round((props.seconds ?? 1) * (props.fps ?? 24))), fps: props.fps ?? 24});
