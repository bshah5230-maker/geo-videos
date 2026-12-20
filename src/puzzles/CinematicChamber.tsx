// Cinematic test chamber (our own design): a tall, deep concrete-and-metal hall.
// - concrete wall panels with deep grooves, steel I-beam columns, a mid-height steel ledge
// - recessed light strips (emissive, kept under the bloom threshold: only objects/trails glow)
// - high ceiling with structural beams and light wells throwing soft volumetric beams into haze
// - polished floor: a real mirror under a dark tinted layer = "slightly reflective"
// - low key light: dark overall exposure, strong contrast (a warm key, a cool rim, little fill)
import React, {useMemo} from 'react';
import {useThree} from '@react-three/fiber';
import * as THREE from 'three';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';

export type CineLook = {
  concrete: string; // wall panels (main)
  panel?: string; // accent wall panels
  seam?: string; // floor tile seams
  ceil?: string; // ceiling light rows
  groove: string; // deep gaps / back of the wall
  steel: string; // columns, ledge, ceiling beams
  floor: string; // floor tint over the mirror
  strip: string; // recessed light strips
  beam: string; // colour of the light shafts
  key: string; // key light colour (warm)
  rim: string; // rim light colour (cool)
  haze: string; // fog colour
  keyI?: number;
};

// light shaft: a cone with a soft additive gradient (bright near the source, fading out and at the edges)
const beamMat = (c: string, strength: number) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {col: {value: new THREE.Color(c)}, k: {value: strength}},
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }',
    fragmentShader:
      'uniform vec3 col; uniform float k; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float a = clamp(vUv.y, 0.0, 1.0); float along = 0.3 + 0.7 * a * a; float e = clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0); float edge = e * e * e; vec3 c = clamp(col * k * along * edge, 0.0, 2.0); gl_FragColor = vec4(c, 1.0); }',
  });

// a wall panel: flat colour, bevelled edges (light top-left, dark bottom-right) and an inset frame,
// so every panel reads as a separate engineered plate, even small on a phone
const panelTex = (base: string, seed: number) => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 500; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
    g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillRect(0, 0, 256, 6);
  g.fillRect(0, 0, 6, 256);
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, 250, 256, 6);
  g.fillRect(250, 0, 6, 256);
  g.strokeStyle = 'rgba(0,0,0,0.4)';
  g.lineWidth = 4;
  g.strokeRect(40, 40, 176, 176);
  g.strokeStyle = 'rgba(255,255,255,0.1)';
  g.lineWidth = 2;
  g.strokeRect(43, 43, 176, 176);
  g.fillStyle = 'rgba(0,0,0,0.5)';
  for (const [x, y] of [[20, 20], [236, 20], [20, 236], [236, 236]]) {
    g.beginPath();
    g.arc(x, y, 4, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

// floor: metal plates (2 x 2 per texture), brushed noise, light/dark bevel seams
const floorTex = (base: string, seam: string) => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  let sd = 5;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
    g.fillRect(rnd() * 256, rnd() * 256, 6 + rnd() * 14, 1);
  }
  for (const o of [0, 128]) {
    g.fillStyle = seam;
    g.fillRect(o, 0, 3, 256);
    g.fillRect(0, o, 256, 3);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(o + 3, 0, 2, 256);
    g.fillRect(0, o + 3, 256, 2);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (const [x, y] of [[12, 12], [116, 12], [12, 116], [116, 116], [140, 12], [244, 12], [140, 116], [244, 116], [12, 140], [116, 140], [12, 244], [116, 244], [140, 140], [244, 140], [140, 244], [244, 244]]) g.fillRect(x - 2, y - 2, 4, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 14);
  return t;
};

// hazard stripes (yellow/black diagonals), tiling
const hazardTex = (rx: number, ry: number) => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#16181c';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#f2c21b';
  for (let k = -64; k < 128; k += 32) {
    g.beginPath();
    g.moveTo(k, 0);
    g.lineTo(k + 16, 0);
    g.lineTo(k + 16 + 64, 64);
    g.lineTo(k + 64, 64);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  return t;
};

// a text label painted on the wall (height markings)
const textTex = (txt: string, fg = '#f4f7ff') => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = fg;
  g.font = 'bold 84px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(txt, 128, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

// Full-scale industrial test hall, in real metres. Scale cues: a normal 2.1 m door, stairs up to a catwalk
// with a 1.1 m railing, hazard stripes, and a height ruler marked every metre (labels every 5 m).
export const CinematicChamber: React.FC<{look: CineLook; cx: number; zBack: number; W?: number; H?: number; D?: number; ruler?: {x: number; z: number}; mirror?: boolean}> = ({look, cx, zBack, W = 46, H = 26, D = 64, ruler, mirror = true}) => {
  const size = useThree((s) => s.size);
  const res = useMemo(() => {
    const std = (c: string, rough = 0.8, metal = 0) => new THREE.MeshStandardMaterial({color: c, roughness: rough, metalness: metal, envMapIntensity: 0.06});
    const mirror = new Reflector(new THREE.PlaneGeometry(W, D), {textureWidth: Math.round(size.width / 2), textureHeight: Math.round(size.height / 2), color: new THREE.Color('#3a4656'), clipBias: 0.003});
    // the mirror's camera is a clone of the main camera: keep it on layer 0 only (no badges in the reflection)
    const mr = mirror as unknown as {getReflectionCamera: (c: THREE.Camera) => THREE.Camera};
    const getRC = mr.getReflectionCamera.bind(mirror);
    mr.getReflectionCamera = (c: THREE.Camera) => {
      const rc = getRC(c);
      rc.layers.set(0);
      return rc;
    };
    const pm = (c: string, seed: number) => new THREE.MeshStandardMaterial({map: panelTex(c, seed), roughness: 0.7, metalness: 0.2, emissive: new THREE.Color(c), emissiveIntensity: 0.1});
    const ft = floorTex(look.floor, look.seam ?? '#203a52');
    ft.repeat.set(W / 4, D / 4);
    const lbl = (t: string) => new THREE.MeshBasicMaterial({map: textTex(t), transparent: true, toneMapped: false, depthWrite: false});
    return {
      panelA: pm(look.concrete, 7),
      panelB: pm(look.panel ?? look.concrete, 11),
      groove: std(look.groove, 1),
      steel: std(look.steel, 0.4, 0.75),
      grate: std('#2b3b52', 0.5, 0.6),
      door: new THREE.MeshStandardMaterial({color: '#8a97a8', roughness: 0.45, metalness: 0.5, envMapIntensity: 0.2}),
      doorWin: new THREE.MeshBasicMaterial({color: new THREE.Color('#bfe6ff').multiplyScalar(0.8), toneMapped: false}),
      rail: std('#c9d3df', 0.35, 0.8),
      floor: new THREE.MeshStandardMaterial({map: ft, roughness: 0.3, metalness: 0.2, envMapIntensity: 0.12, transparent: true, opacity: 0.93}),
      strip: new THREE.MeshBasicMaterial({color: new THREE.Color(look.strip).multiplyScalar(0.95), toneMapped: false}),
      ceil: new THREE.MeshBasicMaterial({color: new THREE.Color(look.ceil ?? '#dff4ff').multiplyScalar(0.95), toneMapped: false}),
      lamp: new THREE.MeshBasicMaterial({color: new THREE.Color('#ffb85c').multiplyScalar(2.4), toneMapped: false}),
      lampHood: std('#1a222c', 0.5, 0.6),
      ruler: new THREE.MeshBasicMaterial({color: new THREE.Color('#f4f7ff').multiplyScalar(0.85), toneMapped: false}),
      hzFloor: new THREE.MeshStandardMaterial({map: hazardTex(30, 1), roughness: 0.6, envMapIntensity: 0.06}),
      hzEdge: new THREE.MeshStandardMaterial({map: hazardTex(60, 1), roughness: 0.6, envMapIntensity: 0.06}),
      hzPost: new THREE.MeshStandardMaterial({map: hazardTex(1, 6), roughness: 0.6, envMapIntensity: 0.06}),
      labels: [5, 10, 15, 20].map((m) => ({m, mat: lbl(`${m} m`)})),
      mirror,
    };
  }, [look, W, D, size.width, size.height]);

  const zMid = zBack + D / 2;
  const cols = Math.round(W / 4);
  const pw = W / cols;
  const rows = Math.floor((H - 1) / 4);
  const ph = (H - 1) / rows;
  const n: React.ReactNode[] = [];
  const box = (key: string, mat: THREE.Material, pos: [number, number, number], sz: [number, number, number]) =>
    n.push(
      <mesh key={key} material={mat} position={pos} castShadow={false}>
        <boxGeometry args={sz} />
      </mesh>,
    );
  // back wall: navy/teal plates
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) box(`p${i}-${j}`, (i * 2 + j) % 5 === 0 ? res.panelB : res.panelA, [cx - W / 2 + pw * (i + 0.5), 1 + ph * (j + 0.5), zBack + 0.05], [pw - 0.12, ph - 0.12, 0.1]);
  // orange strips in the plate gaps
  for (const j of [2, 4]) box(`s${j}`, res.strip, [cx, 1 + ph * j, zBack + 0.08], [W, 0.1, 0.02]);
  // wall columns every 2 bays
  for (let i = 2; i < cols; i += 2) box(`c${i}`, res.steel, [cx - W / 2 + pw * i, H / 2, zBack + 0.35], [0.5, H, 0.6]);
  // portal frames marching into depth, each with an orange strip on its inner face
  const frames = [1, 13, 25, 37, 49];
  frames.forEach((dz, k) => {
    const z = zBack + dz;
    for (const sd of [-1, 1]) {
      box(`fc${k}${sd}`, res.steel, [cx + sd * (W / 2 - 0.7), H / 2, z], [1.4, H, 1.0]);
      box(`fs${k}${sd}`, res.strip, [cx + sd * (W / 2 - 1.42), H / 2, z], [0.04, H - 4, 0.12]);
    }
    box(`fh${k}`, res.steel, [cx, H - 1, z], [W, 2, 1.0]);
    box(`fhs${k}`, res.strip, [cx, H - 2.02, z], [W - 3, 0.04, 0.12]);
  });
  // ceiling light rows (big bright panels, two per bay, in recessed dark frames)
  for (let k = 0; k < frames.length - 1; k++)
    for (const dx of [-15, -7.5, 0, 7.5, 15])
      for (const f of [0.3, 0.7]) {
        const z = zBack + frames[k] + (frames[k + 1] - frames[k]) * f;
        box(`lf${k}${dx}${f}`, res.groove, [cx + dx, H - 0.14, z], [4.6, 0.1, 2.6]);
        box(`l${k}${dx}${f}`, res.ceil, [cx + dx, H - 0.2, z], [4.0, 0.04, 2.0]);
      }
  // steel roof trusses under each header beam: bottom chord + zig-zag diagonals
  frames.forEach((dz, k) => {
    const z = zBack + dz;
    box(`tc${k}`, res.steel, [cx, H - 4.2, z], [W - 3, 0.25, 0.25]);
    for (let x = -W / 2 + 2; x < W / 2 - 2; x += 3) {
      const up = Math.round((x + W / 2) / 3) % 2 === 0;
      n.push(
        <mesh key={`td${k}${x}`} material={res.steel} position={[cx + x + 1.5, H - 3.1, z]} rotation={[0, 0, up ? 0.63 : -0.63]}>
          <boxGeometry args={[3.7, 0.16, 0.16]} />
        </mesh>,
      );
    }
  });
  // warm wall lamps on the back-wall columns (two heights) and on the portal columns
  for (let i = 2; i < cols; i += 2)
    for (const y of [4.5, 13]) {
      box(`lh${i}${y}`, res.lampHood, [cx - W / 2 + pw * i, y + 0.25, zBack + 0.75], [0.7, 0.12, 0.5]);
      box(`lp${i}${y}`, res.lamp, [cx - W / 2 + pw * i, y, zBack + 0.72], [0.45, 0.3, 0.2]);
    }
  // catwalk along the back wall at 8 m: grating deck, hazard kick edge, 1.1 m railing with posts every 2 m
  const cy = 8;
  const cz = zBack + 0.2;
  box('cw', res.grate, [cx, cy, cz + 0.9], [W, 0.15, 1.8]);
  box('cwe', res.hzEdge, [cx, cy + 0.08, cz + 1.81], [W, 0.3, 0.02]);
  box('cwr', res.rail, [cx, cy + 1.1, cz + 1.75], [W, 0.06, 0.06]);
  box('cwm', res.rail, [cx, cy + 0.55, cz + 1.75], [W, 0.04, 0.04]);
  for (let x = -W / 2 + 1; x < W / 2; x += 2) box(`cwp${x}`, res.rail, [cx + x, cy + 0.55, cz + 1.75], [0.05, 1.1, 0.05]);
  // catwalk support brackets
  for (let x = -W / 2 + 3; x < W / 2; x += 6) box(`cwb${x}`, res.steel, [cx + x, cy - 0.5, cz + 0.9], [0.12, 1, 1.6]);
  // stairs: 0.18 m rise, 0.28 m run, 1.2 m wide, from the floor up to the catwalk (right side)
  const steps = Math.round(cy / 0.18);
  const sx0 = 22 - 0.28 * steps;
  const sz0 = zBack + 2.6;
  for (let k = 0; k < steps; k++) box(`st${k}`, res.grate, [cx + sx0 + 0.28 * (k + 0.5), 0.18 * (k + 0.5), sz0], [0.3, 0.18, 1.2]);
  // stair stringer + handrail (sloped)
  {
    const len = Math.hypot(0.28 * steps, cy);
    const ang = Math.atan2(cy, 0.28 * steps);
    n.push(
      <mesh key="ststr" material={res.steel} position={[cx + sx0 + (0.28 * steps) / 2, cy / 2 - 0.15, sz0 + 0.65]} rotation={[0, 0, ang]}>
        <boxGeometry args={[len, 0.3, 0.08]} />
      </mesh>,
      <mesh key="sthr" material={res.rail} position={[cx + sx0 + (0.28 * steps) / 2, cy / 2 + 1.0, sz0 + 0.65]} rotation={[0, 0, ang]}>
        <boxGeometry args={[len, 0.06, 0.06]} />
      </mesh>,
    );
    for (let k = 4; k < steps; k += 8) box(`sthp${k}`, res.rail, [cx + sx0 + 0.28 * k, 0.18 * k + 0.55, sz0 + 0.65], [0.05, 1.1, 0.05]);
  }
  // normal-size door (1.0 × 2.1 m) with a small window, a hazard-striped frame and a lit sign above
  const dx = -13;
  box('door', res.door, [cx + dx, 1.05, zBack + 0.13], [1.0, 2.1, 0.06]);
  box('doorw', res.doorWin, [cx + dx, 1.55, zBack + 0.17], [0.35, 0.45, 0.02]);
  for (const sd of [-1, 1]) box(`doorf${sd}`, res.hzPost, [cx + dx + sd * 0.6, 1.1, zBack + 0.15], [0.2, 2.2, 0.06]);
  box('doorh', res.hzEdge, [cx + dx, 2.3, zBack + 0.15], [1.4, 0.2, 0.06]);
  box('doors', res.doorWin, [cx + dx, 2.75, zBack + 0.15], [0.7, 0.25, 0.04]);
  // normal-size doors up on the catwalk (8 m): the clearest human-scale cue next to the dome
  for (const ux of [-12.5, 12.5]) {
    box(`udoor${ux}`, res.door, [cx + ux, cy + 1.13, zBack + 0.13], [1.0, 2.1, 0.06]);
    box(`udoorw${ux}`, res.doorWin, [cx + ux, cy + 1.63, zBack + 0.17], [0.35, 0.45, 0.02]);
    for (const sd of [-1, 1]) box(`udoorf${ux}${sd}`, res.hzPost, [cx + ux + sd * 0.6, cy + 1.18, zBack + 0.15], [0.2, 2.2, 0.06]);
    box(`udoorh${ux}`, res.hzEdge, [cx + ux, cy + 2.38, zBack + 0.15], [1.4, 0.2, 0.06]);
    box(`udoors${ux}`, res.doorWin, [cx + ux, cy + 2.83, zBack + 0.15], [0.7, 0.25, 0.04]);
  }
  // height ruler on the back wall: ticks every metre, labels every 5 m
  // by default on the back wall; a set-piece standing far in front may put it on a post right beside the
  // action so its marks read true at the action's depth (no perspective mismatch)
  const rx = ruler ? ruler.x : -16.5;
  const rz = ruler ? ruler.z : zBack + 0.12;
  if (ruler) box('rulpost', res.steel, [cx + rx - 0.25, 12.5, rz - 0.2], [0.35, 25, 0.3]);
  box('rul', res.ruler, [cx + rx, 12.5, rz], [0.12, 25, 0.02]);
  for (let m = 1; m <= 25; m++) box(`rt${m}`, res.ruler, [cx + rx + (m % 5 ? 0.25 : 0.55), m, rz], [m % 5 ? 0.5 : 1.1, m % 5 ? 0.06 : 0.12, 0.02]);
  for (const {m, mat} of res.labels)
    n.push(
      <mesh key={`rl${m}`} material={mat} position={[cx + rx + 2.2, m, rz + 0.02]} layers={1}>
        <planeGeometry args={[2.4, 1.2]} />
      </mesh>,
    );
  // hazard band on the floor marking the test zone around the puzzle (±13 m)
  for (const [k, pos, sz] of [
    ['hn', [cx, 0.003, -13.5], [27.5, 0.6]],
    ['hs', [cx, 0.003, 13.5], [27.5, 0.6]],
    ['hw', [cx - 13.5, 0.003, 0], [0.6, 27.5]],
    ['he', [cx + 13.5, 0.003, 0], [0.6, 27.5]],
  ] as [string, [number, number, number], [number, number]][])
    n.push(
      <mesh key={k} material={res.hzFloor} rotation={[-Math.PI / 2, 0, 0]} position={pos}>
        <planeGeometry args={sz} />
      </mesh>,
    );
  return (
    <group>
      {mirror ? (
        <primitive object={res.mirror} rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.004, zMid]} />
      ) : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.004, zMid]} receiveShadow>
          <planeGeometry args={[W, D]} />
          <meshStandardMaterial color={look.floor} roughness={0.6} />
        </mesh>
      )}
      <mesh material={res.floor} rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.001, zMid]} receiveShadow>
        <planeGeometry args={[W, D]} />
      </mesh>
      <mesh material={res.groove} position={[cx, H / 2, zBack - 0.05]}>
        <boxGeometry args={[W, H, 0.1]} />
      </mesh>
      {n}
      {[-1, 1].map((sd) => (
        <mesh key={`w${sd}`} material={res.panelA} position={[cx + (sd * W) / 2, H / 2, zMid]}>
          <boxGeometry args={[0.2, H, D]} />
        </mesh>
      ))}
      <mesh material={res.groove} position={[cx, H, zMid]}>
        <boxGeometry args={[W, 0.2, D]} />
      </mesh>
    </group>
  );
};

// three identical answer markers on the dome (ring + round letter badge), same style for every option
const badgeTex = (letter: string) => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f7ff';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0b1630';
  g.font = 'bold 80px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
// overlay = true (question + pick phase): every marker is the camera-facing half ring drawn on top of the dome,
// so A at the very top shows exactly like B and C (same line, same thickness, same brightness, same badge).
export const DomeMarks: React.FC<{R: number; pos: number[]; marks: {label: string; y: number}[]; side?: number; overlay?: boolean}> = ({R, pos, marks, side = -1, overlay = false}) => {
  // badges live on layer 1: the main camera sees them, the floor mirror (layer 0 only) does not -> no doubled letters
  const camera = useThree((st) => st.camera);
  camera.layers.enable(1);
  const res = useMemo(() => ({ring: new THREE.MeshBasicMaterial({color: new THREE.Color('#f4f7ff').multiplyScalar(0.85), toneMapped: false}), ringTop: new THREE.MeshBasicMaterial({color: new THREE.Color('#f4f7ff').multiplyScalar(0.85), toneMapped: false, depthTest: false, depthWrite: false}), badges: marks.map((m) => new THREE.MeshBasicMaterial({map: badgeTex(m.label), transparent: true, toneMapped: false, depthTest: !overlay, depthWrite: false}))}), [marks, overlay]);
  return (
    <group position={pos as [number, number, number]}>
      {marks.map((m, k) => {
        const y = m.y * R;
        const rr = Math.sqrt(Math.max(0, R * R - y * y)) + 0.02;
        const a = 0.45; // badge sits front-left, away from the ball's path (it slides right), all three on the same side
        const bx = side * Math.sin(a) * (rr + 1.0);
        const bz = Math.cos(a) * (rr + 1.0);
        return (
          <group key={m.label}>
            {overlay ? (
              <mesh material={res.ringTop} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} renderOrder={1}>
                <torusGeometry args={[rr, 0.09, 8, 160, m.y > 0.85 ? Math.PI * 2 : Math.PI]} />
              </mesh>
            ) : (
              <mesh material={res.ring} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]}>
                <torusGeometry args={[rr, 0.07, 8, 160]} />
              </mesh>
            )}
            <mesh material={res.badges[k]} position={[bx, Math.max(y + 0.1, 1.0), bz]} layers={1} renderOrder={1} scale={camera.position.distanceTo(new THREE.Vector3(pos[0] + bx, pos[1] + Math.max(y + 0.1, 1.0), pos[2] + bz)) / 20}>
              <circleGeometry args={[0.75, 40]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
};

// low-key lighting for the chamber: warm key from high side, cool rim from behind, very little fill
export const CineLights: React.FC<{look: CineLook; c: [number, number, number]; s: number}> = ({look, c, s}) => (
  <>
    <hemisphereLight args={[look.rim, look.groove, 0.28]} />
    <spotLight
      color={look.key}
      position={[c[0] + s * 1.2, c[1] + s * 2.6, c[2] + s * 1.6]}
      angle={0.42}
      penumbra={0.6}
      intensity={look.keyI ?? 7}
      decay={0}
      castShadow
      shadow-bias={-0.0004}
      shadow-normalBias={0.02}
      shadow-mapSize-width={2048}
      shadow-mapSize-height={2048}
    />
    <directionalLight color={look.rim} position={[c[0] - s, c[1] + s, c[2] - s * 1.5]} intensity={0.6} />
  </>
);

// soft environment reflections (a generic lit room, pre-blurred), applied ONLY to materials flagged
// userData.env (the ball and the dome): glossy highlights there, the hall itself stays dark
export const CineEnv: React.FC = () => {
  const gl = useThree((st) => st.gl);
  const scene = useThree((st) => st.scene);
  const env = useMemo(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const t = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    return t;
  }, [gl]);
  // after every commit (all siblings mounted) and before the frame is drawn: also correct on a chunk's first frame
  React.useLayoutEffect(() => {
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && m.userData?.env && m.envMap !== env) {
        m.envMap = env;
        m.needsUpdate = true;
      }
    });
  });
  return null;
};
