// One renderer for every "generic" sim: bodies posed from recorded frames, set pieces, tracks,
// a metre-grid wall, height marks, ghost trails (multi-exposure) and a blueprint draw-on mode.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {SimData} from './types';
import {badgeTex, canvasTex, poseAt} from './data';

type Obj = {key: string; shape: 'sphere' | 'box' | 'compound'; size?: number[]; color: string; look?: string; tag?: string; trail?: boolean; parts?: {shape: string; size: number[]; pos: number[]; color: string}[]};
type Static = {shape: string; size: number[]; pos: number[]; rot?: number[]; color?: string; material?: string; visualOnly?: boolean; glow?: boolean; hideAfter?: number};
type Track = {key: string; color: string; z: number; half: number; pts: [number, number][]};
type G = {objects: Obj[]; statics?: Static[]; tracks?: Track[]; grid?: {pos: number[]; w: number; h: number}; marks?: {y: number; label: string}[]};

const P = new THREE.Vector3();
const Q = new THREE.Quaternion();

// ---------------------------------------------------------------- textures
const gridTex = (w: number, h: number, skip: number[] = []) =>
  canvasTex(Math.round(w * 200), Math.round(h * 200), (g) => {
    const W = g.canvas.width;
    const H = g.canvas.height;
    g.fillStyle = 'rgba(255,255,255,0.0)';
    g.clearRect(0, 0, W, H);
    for (let i = 0; i <= w * 10; i++) {
      const x = (i / (w * 10)) * W;
      g.strokeStyle = i % 10 === 0 ? 'rgba(255,255,255,0.4)' : i % 5 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)';
      g.lineWidth = i % 10 === 0 ? 4 : 2;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    for (let j = 0; j <= h * 10; j++) {
      const y = H - (j / (h * 10)) * H;
      g.strokeStyle = j % 10 === 0 ? 'rgba(255,255,255,0.4)' : j % 5 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)';
      g.lineWidth = j % 10 === 0 ? 4 : 2;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(W, y);
      g.stroke();
      if (j % 10 === 0 && j > 0 && !skip.some((y) => Math.abs(y - j / 10) < 0.2)) {
        g.fillStyle = 'rgba(255,255,255,0.75)';
        g.font = 'bold 44px "DejaVu Sans", Arial, sans-serif';
        g.fillText(`${j / 10} m`, 14, y - 12);
      }
    }
  });

const labelTex = (text: string, bg: string, fg = '#ffffff') =>
  canvasTex(512, 160, (g) => {
    g.font = 'bold 84px "DejaVu Sans", Arial, sans-serif';
    const tw = g.measureText(text).width;
    const w = Math.min(500, tw + 70);
    g.fillStyle = bg;
    const x = (512 - w) / 2;
    g.beginPath();
    g.roundRect(x, 20, w, 120, 60);
    g.fill();
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 84);
  });

const ballTex = (look: string | undefined, color: string, letter: string) =>
  canvasTex(1024, 512, (g) => {
    if (look === 'basketball') {
      g.fillStyle = '#e8772e';
      g.fillRect(0, 0, 1024, 512);
      g.strokeStyle = '#2b1a10';
      g.lineWidth = 12;
      for (const x of [0, 256, 512, 768]) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, 512);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(0, 256);
      g.lineTo(1024, 256);
      g.stroke();
      return;
    }
    if (look === 'tennis') {
      g.fillStyle = '#d7f04a';
      g.fillRect(0, 0, 1024, 512);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 18;
      g.beginPath();
      for (let x = 0; x <= 1024; x += 8) g.lineTo(x, 256 + Math.sin((x / 1024) * Math.PI * 4) * 120);
      g.stroke();
      return;
    }
    const base = new THREE.Color(color);
    g.fillStyle = color;
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = '#' + base.clone().lerp(new THREE.Color('#ffffff'), 0.5).getHexString();
    g.fillRect(512, 0, 512, 512);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 238, 1024, 36);
    if (letter.length === 1) {
      g.font = 'bold 170px "DejaVu Sans", Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(letter, 256, 150);
    }
  });

const material = (o: {look?: string; color: string}, map?: THREE.Texture) => {
  switch (o.look) {
    case 'steel':
      return new THREE.MeshStandardMaterial({color: '#c9d1dc', metalness: 0.9, roughness: 0.22});
    case 'foam':
      return new THREE.MeshStandardMaterial({color: '#fff3c4', roughness: 0.95});
    case 'glossy':
      return new THREE.MeshPhysicalMaterial({color: o.color, roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.1, map});
    case 'board':
      return new THREE.MeshStandardMaterial({color: o.color, roughness: 0.6});
    default:
      return new THREE.MeshStandardMaterial({color: map ? '#ffffff' : o.color, roughness: 0.4, map});
  }
};

// Solid mesh that can fade into a white "blueprint" outline (intro draw-on)
const Solid: React.FC<{geo: THREE.BufferGeometry; mat: THREE.Material; bp: number; position?: THREE.Vector3 | number[]; quaternion?: THREE.Quaternion; rotation?: number[]; ghost?: number}> = ({geo, mat, bp, position, quaternion, rotation, ghost}) => {
  const edges = useMemo(() => new THREE.EdgesGeometry(geo, 20), [geo]);
  const m = useMemo(() => {
    if (bp <= 0 && ghost === undefined) return mat;
    const c = (mat as THREE.MeshStandardMaterial).clone();
    const base = mat.transparent ? mat.opacity : 1; // glass stays glass while fading
    c.transparent = true;
    c.opacity = base * (ghost ?? 1) * (1 - bp);
    c.depthWrite = ghost === undefined && bp < 0.5;
    return c;
  }, [mat, bp, ghost]);
  return (
    <group position={position as THREE.Vector3} quaternion={quaternion} rotation={rotation as unknown as THREE.Euler}>
      {(1 - bp) * (ghost ?? 1) > 0.01 && <mesh geometry={geo} material={m} castShadow={ghost === undefined} receiveShadow={ghost === undefined} />}
      {bp > 0.01 && (
        <lineSegments geometry={edges}>
          <lineBasicMaterial color="#cfe8ff" transparent opacity={bp} />
        </lineSegments>
      )}
    </group>
  );
};

// cinematic rim: brightest where the surface turns away from the camera = a clean glowing edge line
const RIM = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {col: {value: new THREE.Color('#a8ecff').multiplyScalar(1.5)}},
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalMatrix*normal; vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
  fragmentShader: 'uniform vec3 col; varying vec3 vN; varying vec3 vV; void main(){ float e = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float r = 1.0 - e; float f = pow(r, 6.0); gl_FragColor = vec4(clamp(col * f, 0.0, 4.0), 1.0); }',
});

// broad, soft fresnel layer: glassy icy look, brighter toward the edges (fake translucency, no real refraction)
const GLASSY = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {col: {value: new THREE.Color('#7fe6ff').multiplyScalar(0.55)}},
  vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalMatrix*normal; vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
  fragmentShader: 'uniform vec3 col; varying vec3 vN; varying vec3 vV; void main(){ float e = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float r = 1.0 - e; gl_FragColor = vec4(clamp(col * r * r, 0.0, 2.0), 1.0); }',
});
const BASE_GLOW = new THREE.MeshBasicMaterial({color: new THREE.Color('#6fe8ff').multiplyScalar(0.55), toneMapped: false}); // dim, below bloom: never draws the eye to C
// soft round blob (radial gradient) used for the contact shadow and contact highlight
const blobTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
const CONTACT_AO = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: {ball: {value: new THREE.Vector3()}, rb: {value: 1}},
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
  fragmentShader: 'uniform vec3 ball; uniform float rb; varying vec3 vW; void main(){ float d = distance(vW, ball); float a = pow(1.0 - smoothstep(rb * 1.0, rb * 2.8, d), 1.5) * 0.72; gl_FragColor = vec4(0.0, 0.04, 0.09, a); }',
});

// an open round cup (lathe: floor, tapered wall, open top), a light rim and a side handle: reads as a cup at any size
type CupPart = {size: [number, number]; pos: number[]; color: string; inner?: string; rim?: string};
type PartR = {geo: THREE.BufferGeometry; mat: THREE.Material; pos: THREE.Vector3; rot?: number[]};
const cupParts = (p: CupPart, cine: boolean): PartR[] => {
  const [r, h] = p.size;
  const glow = (c: string) => (cine ? {emissive: new THREE.Color(c), emissiveIntensity: 0.22} : {});
  const base = new THREE.Vector3(...(p.pos as [number, number, number]));
  const at = (x: number, y: number, z: number) => base.clone().add(new THREE.Vector3(x, y, z));
  const t = r * 0.09;
  const outer = new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(r * 0.86, 0), new THREE.Vector2(r * 0.97, h * 0.12), new THREE.Vector2(r * 1.04, h)], 48);
  const inner = new THREE.LatheGeometry([new THREE.Vector2(r * 1.04 - t, h), new THREE.Vector2(r * 0.97 - t, h * 0.14), new THREE.Vector2(0, h * 0.14)], 48);
  const cupMat = new THREE.MeshStandardMaterial({color: p.color, roughness: 0.4, side: THREE.DoubleSide, ...glow(p.color)});
  const inMat = new THREE.MeshStandardMaterial({color: p.inner ?? p.color, roughness: 0.6, side: THREE.DoubleSide});
  const rimMat = new THREE.MeshStandardMaterial({color: p.rim ?? '#ffffff', roughness: 0.35, ...glow(p.rim ?? '#ffffff')});
  return [
    {geo: outer, mat: cupMat, pos: at(0, 0, 0), rot: undefined as number[] | undefined},
    {geo: inner, mat: inMat, pos: at(0, 0, 0), rot: undefined},
    {geo: new THREE.TorusGeometry(r * 1.04 - t / 2, t * 0.75, 12, 64), mat: rimMat, pos: at(0, h, 0), rot: [Math.PI / 2, 0, 0]},
    {geo: new THREE.TorusGeometry(h * 0.3, r * 0.08, 12, 32, Math.PI), mat: cupMat, pos: at(-r * 1.0, h * 0.52, 0), rot: [0, 0, Math.PI / 2]},
  ];
};

const RIM_BALL = RIM.clone();
RIM_BALL.uniforms = {col: {value: new THREE.Color('#ffd6d0').multiplyScalar(3.2)}};

export const GenericScene: React.FC<{sim: SimData; st: number; bp: number; trails: boolean; badges: boolean | 'tags'; portrait?: boolean; gridAlpha?: number; marks?: boolean; hideShapes?: string[]; letters?: boolean; cine?: boolean}> = ({sim, st, bp, trails, badges, portrait = false, gridAlpha = 1, marks = true, hideShapes = [], letters = true, cine = false}) => {
  const g = sim as unknown as G;
  const res = useMemo(() => {
    const objs = g.objects.map((o) => {
      if (o.shape === 'sphere' && cine && (o as {pattern?: string}).pattern === 'stripe') {
        // cinematic patterned ball: matte-ish, NO glow, crossed stripes so it reads as a ball (and shows its spin)
        const sc = (o as {stripe?: string}).stripe ?? '#26324a';
        const tex = canvasTex(1024, 512, (g) => {
          g.fillStyle = o.color;
          g.fillRect(0, 0, 1024, 512);
          g.fillStyle = sc;
          g.fillRect(0, 216, 1024, 80);
          for (const x of [0, 512]) g.fillRect(x + 216, 0, 80, 512);
        });
        return {geo: new THREE.SphereGeometry(o.size![0], 64, 48), mat: new THREE.MeshPhysicalMaterial({map: tex, roughness: 0.45, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.4, envMapIntensity: 0.45, userData: {env: true}} as THREE.MeshPhysicalMaterialParameters), parts: null};
      }
      if (o.shape === 'sphere' && cine && (o as {pattern?: string}).pattern === 'solid')
        // cinematic solid ball: one colour, no glow, no pattern, so it looks the same from every angle
        return {geo: new THREE.SphereGeometry(o.size![0], 64, 48), mat: new THREE.MeshPhysicalMaterial({color: o.color, roughness: 0.42, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.5, envMapIntensity: 0.4, userData: {env: true}} as THREE.MeshPhysicalMaterialParameters), parts: null};
      if (o.shape === 'sphere' && cine)
        // cinematic: plain glossy ball, soft highlights from the hall's lights (environment reflections)
        return {geo: new THREE.SphereGeometry(o.size![0], 64, 48), mat: new THREE.MeshPhysicalMaterial({color: o.color === '#ff6b6b' ? '#d90f1a' : o.color, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1, envMapIntensity: 0.9, emissive: o.color === '#ff6b6b' || !o.color ? new THREE.Color('#6a0008') : new THREE.Color(o.color).multiplyScalar(0.12), emissiveIntensity: 0.55, userData: {env: true}} as THREE.MeshPhysicalMaterialParameters), parts: null};
      if (o.shape === 'sphere') {
        const tex = o.look === 'steel' || o.look === 'foam' ? undefined : ballTex(o.look, o.color, letters ? o.key : ''); // no letter when A/B/C are answers, not objects
        return {geo: new THREE.SphereGeometry(o.size![0], 48, 32), mat: material(o, tex), parts: null};
      }
      if (o.shape === 'box') return {geo: new THREE.BoxGeometry(...(o.size as [number, number, number])), mat: material(o), parts: null};
      return {
        geo: null,
        mat: null,
        parts: (o.parts ?? []).flatMap((p): PartR[] => (p.shape === 'cup' ? cupParts(p as unknown as CupPart, cine) : [{geo: new THREE.BoxGeometry(...(p.size as [number, number, number])), mat: new THREE.MeshStandardMaterial({color: p.color, roughness: 0.45, ...(cine ? {emissive: new THREE.Color(p.color), emissiveIntensity: 0.28} : {}), ...((p as {opacity?: number}).opacity !== undefined ? {transparent: true, opacity: (p as {opacity?: number}).opacity, depthWrite: false} : {})}), pos: new THREE.Vector3(...(p.pos as [number, number, number])), rot: undefined as number[] | undefined} as PartR])),
      };
    });
    const statics = (g.statics ?? []).map((s) => {
      let geo: THREE.BufferGeometry;
      if (s.shape === 'box') geo = new THREE.BoxGeometry(...(s.size as [number, number, number]));
      else if (s.shape === 'cylinder') geo = new THREE.CylinderGeometry(s.size[0], s.size[0], s.size[1], 40);
      else if (s.shape === 'tube') geo = new THREE.CylinderGeometry(s.size[0], s.size[0], s.size[1], 48, 1, true);
      else geo = new THREE.SphereGeometry(s.size[0], 96, 48, 0, Math.PI * 2, 0, Math.PI / 2); // hemisphere
      let mat: THREE.Material;
      // cinematic hall: solid props become dark polished stone so the glows carry the frame
      if (cine && (s.shape === 'hemisphere' || s.material === 'ice')) mat = new THREE.MeshPhysicalMaterial({color: '#1597d4', roughness: 0.55, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.75, specularIntensity: 0.3, envMapIntensity: 0.22, sheen: 0.35, sheenColor: new THREE.Color('#9eeeff'), emissive: new THREE.Color('#06415e'), emissiveIntensity: 0.3, userData: {env: true}} as THREE.MeshPhysicalMaterialParameters); // glossy icy-blue, soft highlights (no hotspot)
      else if (s.material === 'glass') mat = new THREE.MeshPhysicalMaterial({color: '#dff3ff', transparent: true, opacity: 0.16, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false});
      else if (s.material === 'ice') mat = new THREE.MeshPhysicalMaterial({color: s.color, roughness: 0.08, clearcoat: 1, transmission: 0.25, thickness: 0.5, transparent: true, opacity: 0.92});
      else if (s.material === 'tower') mat = new THREE.MeshStandardMaterial({color: s.color ?? '#2b3b52', roughness: 0.45, metalness: 0.6});
      else if (s.glow) mat = new THREE.MeshBasicMaterial({color: s.color, toneMapped: false});
      else mat = new THREE.MeshStandardMaterial({color: s.color ?? '#ffffff', roughness: 0.55});
      return {s, geo, mat};
    });
    const tracks = (g.tracks ?? []).map((tr) => {
      const n = tr.pts.length;
      const pos: number[] = [];
      const idx: number[] = [];
      tr.pts.forEach(([x, y]) => pos.push(x, y, tr.z - tr.half, x, y, tr.z + tr.half));
      for (let k = 0; k < n - 1; k++) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
      const top = new THREE.BufferGeometry();
      top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      top.setIndex(idx);
      top.computeVertexNormals();
      const rails = [-1, 1].map((sz) => {
        const curve = new THREE.CatmullRomCurve3(tr.pts.map(([x, y], k) => {
          // rail sits a little "above" the surface along its normal
          const a = tr.pts[Math.max(0, k - 1)];
          const b = tr.pts[Math.min(n - 1, k + 1)];
          const tx = b[0] - a[0];
          const ty = b[1] - a[1];
          const l = Math.hypot(tx, ty) || 1;
          return new THREE.Vector3(x - (ty / l) * 0.02, y + (tx / l) * 0.02, tr.z + sz * tr.half);
        }));
        return new THREE.TubeGeometry(curve, n * 2, 0.008, 6, false);
      });
      return {tr, top, rails};
    });
    // metre labels make way for height marks (START, LOOP TOP...) so labels never overlap
    const grid = g.grid ? {tex: gridTex(g.grid.w, g.grid.h, (g.marks ?? []).map((m) => m.y - (g.grid!.pos[1] ?? 0))), ...g.grid} : null;
    const tags = g.objects.map((o) => (o.tag ? labelTex(o.tag, '#14213d') : o.key.length === 1 ? badgeTex(o.key, o.color) : null));
    const markTex = (g.marks ?? []).map((m) => labelTex(m.label, 'rgba(255,255,255,0.9)', '#14213d'));
    // one neutral ghost material for every object: trails look identical, so they never hint
    const ghostMat = new THREE.MeshBasicMaterial({color: '#ffffff', transparent: true});
    return {objs, statics, tracks, grid, tags, markTex, ghostMat};
  }, [g, cine]);

  // Shorts: the camera is close, so a lighter, shorter trail (it must never hide the object)
  const ghosts = trails ? (portrait ? [0.06, 0.12, 0.18, 0.24] : [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4]) : [];
  const ghostA = portrait ? 0.16 : 0.32;
  const drawBody = (i: number, t: number, ghost?: number, key = '') => {
    if ((g.objects[i] as {look?: string}).look === 'pilot-cart') return null; // drawn with its rider by PilotCart
    if ((g.objects[i] as {look?: string}).look === 'marker') return null; // a trail-only track (e.g. a board's tip)
    poseAt(sim, i, Math.max(0, t), P, Q);
    const r = res.objs[i];
    const pos = P.clone();
    const q = Q.clone();
    if (r.parts)
      return (
        <group key={`b${i}${key}`} position={pos} quaternion={q}>
          {r.parts.map((p, k) => (
            <Solid key={k} geo={p.geo} mat={ghost === undefined ? p.mat : res.ghostMat} bp={bp} position={p.pos} rotation={p.rot} ghost={ghost} />
          ))}
        </group>
      );
    return <Solid key={`b${i}${key}`} geo={r.geo!} mat={ghost === undefined ? r.mat! : res.ghostMat} bp={bp} position={pos} quaternion={q} ghost={ghost} />;
  };

  return (
    <group>
      {res.grid && (
        <mesh position={[res.grid.pos[0], res.grid.pos[1] + res.grid.h / 2, res.grid.pos[2]]}>
          <planeGeometry args={[res.grid.w, res.grid.h]} />
          <meshBasicMaterial map={res.grid.tex} transparent opacity={0.9 * gridAlpha * (1 - bp * 0.4)} toneMapped={false} depthWrite={false} />
        </mesh>
      )}
      {res.statics.map(({s, geo, mat}, k) =>
        (s.hideAfter !== undefined && st > s.hideAfter) || hideShapes.includes(s.shape) ? null : (
          <group key={`s${k}`}>
            <Solid geo={geo} mat={mat} bp={bp} position={s.pos} rotation={s.rot} />
            {cine && (s.shape === 'hemisphere' || s.material === 'ice') && (
              <>
                <mesh geometry={geo} material={RIM} position={s.pos as [number, number, number]} rotation={(s.rot ?? [0, 0, 0]) as [number, number, number]} scale={1.004} />
                <mesh geometry={geo} material={GLASSY} position={s.pos as [number, number, number]} rotation={(s.rot ?? [0, 0, 0]) as [number, number, number]} scale={1.002} />
                {s.shape === 'hemisphere' && (() => {
                  // contact shadow painted ON the curved surface: darkens the dome around the ball while it touches
                  const bi = g.objects.findIndex((o) => o.shape === 'sphere');
                  if (bi < 0) return null;
                  poseAt(sim, bi, st, P, Q);
                  const rb = g.objects[bi].size?.[0] ?? 0.1;
                  CONTACT_AO.uniforms.ball.value.set(P.x, P.y, P.z);
                  CONTACT_AO.uniforms.rb.value = rb;
                  return <mesh geometry={geo} material={CONTACT_AO} position={s.pos as [number, number, number]} scale={1.003} renderOrder={1} />;
                })()}
                {s.shape === 'hemisphere' && (
                  <mesh material={BASE_GLOW} position={[s.pos[0], 0.06, s.pos[2]]} rotation={[Math.PI / 2, 0, 0]}>
                    <torusGeometry args={[s.size[0] + 0.05, 0.11, 12, 200]} />
                  </mesh>
                )}
              </>
            )}
          </group>
        ),
      )}
      {res.tracks.map(({tr, top, rails}, k) => (
        <group key={`t${k}`}>
          <Solid geo={top} mat={new THREE.MeshStandardMaterial({color: '#f4f1ff', roughness: 0.5, side: THREE.DoubleSide})} bp={bp} />
          {rails.map((r, j) => (
            <Solid key={j} geo={r} mat={new THREE.MeshStandardMaterial({color: tr.color, roughness: 0.4})} bp={bp} />
          ))}
        </group>
      ))}
      {(marks ? g.marks ?? [] : []).map((m, k) => (
        <group key={`m${k}`}>
          <mesh position={[res.grid ? res.grid.pos[0] : 0, m.y, (res.grid?.pos[2] ?? -0.5) + 0.01]}>
            <planeGeometry args={[res.grid?.w ?? 3, 0.012]} />
            <meshBasicMaterial color="#ffd23f" toneMapped={false} />
          </mesh>
          <sprite position={[(res.grid ? res.grid.pos[0] - res.grid.w / 2 : -1.5) + 0.35, m.y + 0.07, (res.grid?.pos[2] ?? -0.5) + 0.02]} scale={[0.5, 0.16, 1]}>
            <spriteMaterial map={res.markTex[k]} transparent toneMapped={false} />
          </sprite>
        </group>
      ))}
      {g.objects.map((o, i) => (
        <group key={`o${i}`} renderOrder={cine ? 2 : 0}>
          {drawBody(i, st)}
          {cine && o.shape === 'sphere' && (() => {
            poseAt(sim, i, st, P, Q);
            return (
              <mesh material={RIM_BALL} position={[P.x, P.y, P.z]}>
                <sphereGeometry args={[(o.size?.[0] ?? 0.1) * 1.01, 48, 32]} />
              </mesh>
            );
          })()}
          {o.trail &&
            ghosts.map((d, k) => {
              // a ghost only where the object really was earlier (never stacked on top of it at rest)
              if (st - d < 0) return null;
              poseAt(sim, i, st, P, Q);
              const x = P.x, y = P.y, z = P.z;
              poseAt(sim, i, st - d, P, Q);
              if (Math.hypot(P.x - x, P.y - y, P.z - z) < (portrait ? 1.6 : 0.6) * (o.size?.[0] ?? 0.05)) return null;
              return drawBody(i, st - d, ghostA * (1 - k / ghosts.length), `g${k}`);
            })}
          {(badges === true || (badges === 'tags' && o.tag)) && res.tags[i] && o.shape !== 'compound' && o.key !== 'BOARD' && (() => {
            poseAt(sim, i, st, P, Q);
            const sz = o.size ?? [0.1];
            const h = o.shape === 'sphere' ? sz[0] : (sz[1] ?? 0.1) / 2;
            // Shorts: the camera is close, so letters stay modest next to their object
            const scale = portrait ? (o.tag ? Math.min(0.12, sz[0] * 0.55) : Math.min(0.15, 0.75 * (o.shape === 'sphere' ? sz[0] : Math.min(sz[0], sz[1] ?? sz[0])))) : o.tag ? Math.max(0.12, Math.min(0.2, sz[0] * 1.1)) : Math.max(0.08, Math.min(0.26, sz[0] * 1.6));
            return (
              <sprite position={[P.x, P.y + h + scale * 0.55, P.z]} scale={o.tag ? [scale * 3.2, scale, 1] : [scale, scale, 1]} renderOrder={10}>
                <spriteMaterial map={res.tags[i]!} transparent depthTest={false} toneMapped={false} />
              </sprite>
            );
          })()}
        </group>
      ))}
    </group>
  );
};
