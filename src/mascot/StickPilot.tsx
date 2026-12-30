// Generic 3D stick-character rig (engine part). The DESIGN (colours, badge text, name) is passed in by the
// caller from the private stories repo; nothing brand-specific is hard-coded here.
//
// Real scale in metres, ~1.8 m tall, facing +z. Pose = joint angles in degrees. The face is drawn on a
// glowing visor (expressions as eye shapes), so it reads without a mouth or a voice.
import React, {useMemo} from 'react';
import * as THREE from 'three';

export type PilotDesign = {
  limb: string; // stick limbs + torso
  accent: string; // vest, helmet stripe, backpack
  accentDark: string; // gloves, boots, belt
  helmet: string; // helmet shell
  strap: string; // harness straps
  visor: string; // visor glass
  eyes: string; // eye glow
  badge: string; // badge text, e.g. "01"
  faceGlow?: number; // brightness of the visor face lines (cartoon rig, default 1.25)
  // optional head styling for the cartoon rig
  head?: {
    scale?: [number, number, number]; // helmet shape (e.g. taller egg, wider bean)
    stripe?: boolean; // centre stripe (default on)
    goggles?: string; // lens colour: aviator goggles pushed up on the helmet
    fin?: boolean; // swept crest on top
    antenna?: string; // glow colour: small antenna with a light
    pods?: 'round' | 'none' | 'wing'; // ear pods
  };
};

// Optional full-quaternion joint overrides (an animation layer drives these; joints not given fall back to the Pose angles)
export type JointName = 'pelvis' | 'spine' | 'head' | 'shoulderL' | 'shoulderR' | 'elbowL' | 'elbowR' | 'wristL' | 'wristR' | 'hipL' | 'hipR' | 'kneeL' | 'kneeR' | 'ankleL' | 'ankleR' | 'pack';
export type Joints = Partial<Record<JointName, THREE.Quaternion>>;
// live face: cross-fade between two faces, eyes shifted toward a look target (texture px), blink 0..1
export type LiveFace = {a: Face; b: Face; u: number; look?: [number, number]; blink?: number};
export type Face = 'neutral' | 'happy' | 'think' | 'shock' | 'squint' | 'focus' | 'dizzy' | 'excited' | 'confident' | 'nervous' | 'terrified' | 'embarrassed' | 'triumphant' | 'toldyou';

export type Pose = {
  root?: {y?: number; x?: number; rx?: number; ry?: number; rz?: number}; // pelvis offset (m) + body rotation
  spine?: {x?: number; z?: number; y?: number}; // + x = lean forward, y = twist
  head?: {x?: number; y?: number; z?: number}; // + x = nod down, y = turn, z = tilt
  armL?: {fwd?: number; out?: number; twist?: number; elbow?: number; thumb?: boolean; wrist?: [number, number, number]; hand?: string; reach?: [number, number, number]; reachHead?: [number, number, number]; pole?: [number, number, number]};
  armR?: {fwd?: number; out?: number; twist?: number; elbow?: number; thumb?: boolean; wrist?: [number, number, number]; hand?: string; reach?: [number, number, number]; reachHead?: [number, number, number]; pole?: [number, number, number]};
  shrug?: number; // 0..1 lifts both shoulders (motion layer)
  squash?: number; // 1 = none, <1 squash, >1 stretch (cartoon rig)
  hop?: number; // jump height (m) of a repeating little hop while held (motion layer)
  fromBase?: ('arms' | 'spine' | 'head' | 'pelvis' | 'legs')[]; // parts taken from the base motion clip (motion layer)
  legL?: {fwd?: number; out?: number; knee?: number; boot?: boolean}; // boot: false = bare foot (the boot is off)
  legR?: {fwd?: number; out?: number; knee?: number; boot?: boolean};
  face?: Face | string;
};

const D = Math.PI / 180;

// visor face: eyes only, drawn as glowing shapes (emissive map)
const faceCache: Partial<Record<Face, THREE.CanvasTexture>> = {};
const faceTex = (face: Face) => (faceCache[face] ??= faceTexRaw(face));
const faceTexRaw = (face: Face) => {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const pill = (x: number, y: number, w: number, h: number) => {
    const r = Math.min(w, h) / 2;
    g.beginPath();
    g.roundRect(x - w / 2, y - h / 2, w, h, r);
    g.fill();
  };
  const L = 196;
  const R = 316;
  const Y = 122;
  switch (face) {
    case 'neutral':
      pill(L, Y, 40, 74);
      pill(R, Y, 40, 74);
      break;
    case 'focus': // determined: slightly narrowed, angled lids
      pill(L, Y + 6, 44, 56);
      pill(R, Y + 6, 44, 56);
      g.fillStyle = '#000';
      g.beginPath();
      g.moveTo(L - 30, Y - 34);
      g.lineTo(L + 30, Y - 12);
      g.lineTo(L + 30, Y - 40);
      g.fill();
      g.beginPath();
      g.moveTo(R + 30, Y - 34);
      g.lineTo(R - 30, Y - 12);
      g.lineTo(R - 30, Y - 40);
      g.fill();
      break;
    case 'happy': // ^ ^
      g.lineWidth = 18;
      for (const x of [L, R]) {
        g.beginPath();
        g.moveTo(x - 30, Y + 16);
        g.lineTo(x, Y - 20);
        g.lineTo(x + 30, Y + 16);
        g.stroke();
      }
      break;
    case 'think': // one eye up and open, one flat: pondering
      pill(L - 8, Y - 14, 40, 64);
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(R - 26, Y);
      g.lineTo(R + 26, Y - 6);
      g.stroke();
      break;
    case 'shock': // big round eyes
      for (const x of [L - 6, R + 6]) {
        g.beginPath();
        g.arc(x, Y - 4, 40, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#000';
      for (const x of [L - 6, R + 6]) {
        g.beginPath();
        g.arc(x, Y - 4, 14, 0, Math.PI * 2);
        g.fill();
      }
      // "!" between and above the eyes: surprise, distinct from terrified
      g.fillStyle = '#ffd84a';
      g.beginPath();
      g.roundRect(256 - 9, Y - 84, 18, 52, 9);
      g.fill();
      g.beginPath();
      g.arc(256, Y - 14, 10, 0, Math.PI * 2);
      g.fill();
      break;
    case 'dizzy': // spiral eyes: comedic dizziness, never "knocked out"
      g.lineWidth = 15;
      for (const [x, dir] of [[L - 6, 1], [R + 6, -1]] as [number, number][]) {
        g.beginPath();
        for (let k = 0; k <= 80; k++) {
          const a = (k / 80) * Math.PI * 4.4;
          const r = 2 + (k / 80) * 46;
          const px = x + Math.cos(a * dir) * r;
          const py = Y + Math.sin(a * dir) * r;
          if (k) g.lineTo(px, py);
          else g.moveTo(px, py);
        }
        g.stroke();
      }
      break;
    case 'excited': // big bright eyes with sparkles
      pill(L, Y, 54, 92);
      pill(R, Y, 54, 92);
      g.fillStyle = '#000';
      for (const x of [L, R]) {
        g.beginPath();
        g.arc(x + 9, Y - 22, 10, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#fff';
      for (const [x, y, r] of [[L - 62, Y - 44, 13], [R + 62, Y - 44, 13], [R + 78, Y + 18, 8]] as [number, number, number][]) {
        g.beginPath();
        for (let k = 0; k < 8; k++) {
          const a = (Math.PI / 4) * k;
          const rr = k % 2 ? r * 0.35 : r;
          g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.closePath();
        g.fill();
      }
      break;
    case 'confident': // calm, half-lidded: flat top lids
      for (const x of [L, R]) {
        g.beginPath();
        g.ellipse(x, Y + 12, 30, 34, 0, 0, Math.PI);
        g.fill();
        g.fillRect(x - 30, Y + 4, 60, 10);
      }
      g.lineWidth = 12;
      g.beginPath();
      g.moveTo(L - 34, Y - 16);
      g.lineTo(L + 30, Y - 10);
      g.moveTo(R - 30, Y - 10);
      g.lineTo(R + 34, Y - 16);
      g.stroke();
      break;
    case 'nervous': // small eyes glancing sideways + a sweat drop
      pill(L - 22, Y + 6, 30, 46);
      pill(R - 22, Y + 6, 30, 46);
      g.lineWidth = 10;
      g.beginPath();
      g.moveTo(L - 40, Y - 34);
      g.lineTo(L + 4, Y - 26);
      g.moveTo(R - 44, Y - 26);
      g.lineTo(R, Y - 34);
      g.stroke();
      g.fillStyle = '#9fe0ff';
      g.beginPath();
      g.moveTo(R + 70, Y - 40);
      g.quadraticCurveTo(R + 92, Y - 4, R + 70, Y + 8);
      g.quadraticCurveTo(R + 48, Y - 4, R + 70, Y - 40);
      g.fill();
      break;
    case 'terrified': // huge eyes, tiny pupils, wobble lines
      for (const x of [L - 8, R + 8]) {
        g.beginPath();
        g.arc(x, Y, 46, 0, Math.PI * 2);
        g.fill();
      }
      // trembling pupils: a solid pupil plus faint ghost copies either side
      for (const [dx, a] of [[-11, 0.45], [11, 0.45], [0, 1]] as [number, number][]) {
        g.fillStyle = `rgba(0,0,0,${a})`;
        for (const x of [L - 8, R + 8]) {
          g.beginPath();
          g.arc(x + dx, Y + 4, 9, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.fillStyle = '#9fe0ff';
      for (const [x, y, k] of [[L - 92, Y - 30, 1], [R + 92, Y - 36, 1.1], [R + 100, Y + 22, 0.8]] as [number, number, number][]) {
        g.beginPath();
        g.moveTo(x, y - 22 * k);
        g.quadraticCurveTo(x + 15 * k, y + 4 * k, x, y + 12 * k);
        g.quadraticCurveTo(x - 15 * k, y + 4 * k, x, y - 22 * k);
        g.fill();
      }
      g.strokeStyle = '#fff';
      g.lineWidth = 6;
      for (const [x, d] of [[L - 76, -1], [R + 76, 1]] as [number, number][]) {
        g.beginPath();
        for (let k = 0; k <= 12; k++) g[k ? 'lineTo' : 'moveTo'](x + d * (k % 2 ? 8 : 0), Y - 40 + k * 7);
        g.stroke();
      }
      break;
    case 'embarrassed': // eyes closed in soft down-arcs + pink blush
      g.lineWidth = 15;
      for (const x of [L, R]) {
        g.beginPath();
        g.arc(x, Y - 6, 28, 0.15 * Math.PI, 0.85 * Math.PI);
        g.stroke();
      }
      g.strokeStyle = '#ff7ab8';
      g.lineWidth = 8;
      for (const x of [L - 10, R + 10])
        for (let k = 0; k < 3; k++) {
          g.beginPath();
          g.moveTo(x - 18 + k * 14, Y + 50);
          g.lineTo(x - 8 + k * 14, Y + 34);
          g.stroke();
        }
      break;
    case 'triumphant': // bold happy arcs + star glints
      g.lineWidth = 20;
      for (const x of [L, R]) {
        g.beginPath();
        g.arc(x, Y + 22, 34, 1.15 * Math.PI, 1.85 * Math.PI);
        g.stroke();
      }
      for (const [x, y, r] of [[L - 66, Y - 46, 16], [R + 66, Y - 46, 16]] as [number, number, number][]) {
        g.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (Math.PI / 5) * k - Math.PI / 2;
          const rr = k % 2 ? r * 0.42 : r;
          g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        g.closePath();
        g.fill();
      }
      break;
    case 'toldyou': // smug: one eye winking (^), the other half-lidded
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(L - 28, Y + 10);
      g.lineTo(L, Y - 14);
      g.lineTo(L + 28, Y + 10);
      g.stroke();
      g.beginPath();
      g.ellipse(R, Y + 10, 28, 30, 0, 0, Math.PI);
      g.fill();
      g.fillRect(R - 28, Y + 2, 56, 10);
      g.lineWidth = 11;
      g.beginPath();
      g.moveTo(R - 30, Y - 22);
      g.lineTo(R + 32, Y - 8);
      g.stroke();
      break;
    case 'squint': // > <  (comedic "oof", never injury)
      g.lineWidth = 16;
      g.beginPath();
      g.moveTo(L - 26, Y - 26);
      g.lineTo(L + 22, Y);
      g.lineTo(L - 26, Y + 26);
      g.stroke();
      g.beginPath();
      g.moveTo(R + 26, Y - 26);
      g.lineTo(R - 22, Y);
      g.lineTo(R + 26, Y + 26);
      g.stroke();
      break;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const badgeTex = (text: string, bg: string) => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 2;
    g[k ? 'lineTo' : 'moveTo'](64 + 60 * Math.cos(a), 64 + 60 * Math.sin(a));
  }
  g.closePath();
  g.fill();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = 'bold 58px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  return t;
};

// capsule from the joint down along -y
const Bone: React.FC<{len: number; r: number; mat: THREE.Material}> = ({len, r, mat}) => (
  <mesh material={mat} position={[0, -len / 2, 0]} castShadow>
    <capsuleGeometry args={[r, Math.max(0.001, len - 2 * r), 8, 16]} />
  </mesh>
);

export const StickPilot: React.FC<{design: PilotDesign; pose?: Pose; position?: [number, number, number]; rotationY?: number; scale?: number; joints?: Joints; pelvisPos?: [number, number, number]; live?: LiveFace; shoulderLift?: [number, number]}> = ({design, pose = {}, position = [0, 0, 0], rotationY = 0, scale = 1, joints, pelvisPos, live, shoulderLift}) => {
  const J = (k: JointName, e: THREE.Euler | [number, number, number]) => (joints?.[k] ? {quaternion: joints[k]} : {rotation: e});
  const m = useMemo(() => {
    const st = (c: string, rough = 0.45, metal = 0) => new THREE.MeshStandardMaterial({color: c, roughness: rough, metalness: metal});
    return {
      limb: new THREE.MeshPhysicalMaterial({color: design.limb, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3}),
      accent: new THREE.MeshPhysicalMaterial({color: design.accent, roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.4}),
      dark: st(design.accentDark, 0.5),
      glove: new THREE.MeshStandardMaterial({color: design.accent, roughness: 0.4, emissive: new THREE.Color(design.accent), emissiveIntensity: 0.32}),
      helmet: new THREE.MeshPhysicalMaterial({color: design.helmet, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15}),
      strap: st(design.strap, 0.35, 0.6),
      glow: new THREE.MeshBasicMaterial({color: new THREE.Color(design.eyes).multiplyScalar(1.6), toneMapped: false}),
      badge: new THREE.MeshBasicMaterial({map: badgeTex(design.badge, design.accentDark), transparent: true}),
    };
  }, [design]);
  const face = pose.face ?? 'neutral';
  const visor = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: design.visor,
        roughness: 0.12,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        emissive: new THREE.Color(design.eyes).multiplyScalar(1.5),
        emissiveMap: faceTex(face as Face),
      }),
    [design, face],
  );
  // live face: composite two cached faces each frame (cross-fade), shifted toward the look target, with blinks
  const liveCanvas = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return {c, t};
  }, []);
  if (live) {
    const g = liveCanvas.c.getContext('2d')!;
    g.clearRect(0, 0, 512, 256);
    const [dx, dy] = live.look ?? [0, 0];
    const bl = Math.max(0, Math.min(1, live.blink ?? 0));
    const sy = 1 - 0.9 * bl; // eyes squash toward the eye line (y 122) while blinking
    const draw = (f: Face, a: number) => {
      if (a <= 0.001) return;
      g.globalAlpha = a;
      g.setTransform(1, 0, 0, sy, dx, dy + 122 * (1 - sy));
      g.drawImage(faceTex(f).image as HTMLCanvasElement, 0, 0);
    };
    draw(live.a, 1 - live.u);
    draw(live.b, live.u);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    liveCanvas.t.needsUpdate = true;
    visor.emissiveMap = liveCanvas.t;
  }
  const rt = pose.root ?? {};
  const sp = pose.spine ?? {};
  const hd = pose.head ?? {};
  // proportions (m): pelvis 0.95, torso 0.48, neck 0.06, head r 0.13; arms 0.30 + 0.27; legs 0.44 + 0.44
  const arm = (side: 1 | -1, a: Pose['armL'] = {}) => (
    <group position={[0.075 * side, -0.04 + (shoulderLift?.[side === 1 ? 0 : 1] ?? 0), 0]} {...J(side === 1 ? 'shoulderL' : 'shoulderR', new THREE.Euler(-(a.fwd ?? 0) * D, (a.twist ?? 0) * D * side, (a.out ?? 12) * D * side, 'YXZ'))}>
      <mesh material={m.limb}>
        <sphereGeometry args={[0.05, 16, 12]} />
      </mesh>
      <Bone len={0.3} r={0.042} mat={m.limb} />
      <group position={[0, -0.3, 0]} {...J(side === 1 ? 'elbowL' : 'elbowR', [-(a.elbow ?? 8) * D, 0, 0])}>
        <mesh material={m.limb}>
          <sphereGeometry args={[0.044, 16, 12]} />
        </mesh>
        <Bone len={0.25} r={0.04} mat={m.limb} />
        <group position={[0, -0.25, 0]} {...J(side === 1 ? 'wristL' : 'wristR', [0, 0, 0])}>
          <mesh material={m.glove} position={[0, -0.03, 0]} scale={[1, 1.15, 0.85]} castShadow>
            <sphereGeometry args={[0.058, 18, 14]} />
          </mesh>
          {a.thumb ? (
            // thumbs-up: a thumb along the glove's local +z (points up when the forearm is level)
            <mesh material={m.glove} position={[0, -0.02, 0.075]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <capsuleGeometry args={[0.022, 0.05, 6, 12]} />
            </mesh>
          ) : null}
        </group>
      </group>
    </group>
  );
  const leg = (side: 1 | -1, l: Pose['legL'] = {}) => (
    <group position={[0.075 * side, 0, 0]} {...J(side === 1 ? 'hipL' : 'hipR', new THREE.Euler(-(l.fwd ?? 0) * D, 0, (l.out ?? 3) * D * side, 'YXZ'))}>
      <Bone len={0.44} r={0.047} mat={m.limb} />
      <group position={[0, -0.44, 0]} {...J(side === 1 ? 'kneeL' : 'kneeR', [(l.knee ?? 0) * D, 0, 0])}>
        <mesh material={m.limb}>
          <sphereGeometry args={[0.049, 16, 12]} />
        </mesh>
        <Bone len={0.4} r={0.045} mat={m.limb} />
        {/* boot (ankle joint at the shin's end, so a planted foot can stay flat) */}
        <group position={[0, -0.4, 0]} {...J(side === 1 ? 'ankleL' : 'ankleR', [0, 0, 0])}>
          {l.boot === false ? (
            <mesh material={m.limb} position={[0, -0.02, 0.03]} castShadow>
              <sphereGeometry args={[0.05, 14, 10]} />
            </mesh>
          ) : (<>
          <mesh material={m.dark} position={[0, -0.03, 0.045]} castShadow>
            <boxGeometry args={[0.11, 0.08, 0.22]} />
          </mesh>
          <mesh material={m.accent} position={[0, 0.015, 0.045]}>
            <boxGeometry args={[0.115, 0.02, 0.225]} />
          </mesh></>)}
        </group>
      </group>
    </group>
  );
  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={scale}>
      <group position={pelvisPos ?? [rt.x ?? 0, 0.95 + (rt.y ?? 0), 0]} {...J('pelvis', new THREE.Euler((rt.rx ?? 0) * D, (rt.ry ?? 0) * D, (rt.rz ?? 0) * D, 'YXZ'))}>
        {/* belt */}
        <mesh material={m.dark} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <torusGeometry args={[0.075, 0.025, 10, 28]} />
        </mesh>
        {leg(1, pose.legL)}
        {leg(-1, pose.legR)}
        <group {...J('spine', [(sp.x ?? 0) * D, 0, (sp.z ?? 0) * D])}>
          {/* torso stick */}
          <mesh material={m.limb} position={[0, 0.24, 0]} castShadow>
            <capsuleGeometry args={[0.055, 0.4, 8, 16]} />
          </mesh>
          {/* lab vest: short rounded body over the chest, with an X harness and the pilot badge */}
          <mesh material={m.accent} position={[0, 0.34, 0]} scale={[1, 1, 0.72]} castShadow>
            <capsuleGeometry args={[0.105, 0.14, 8, 20]} />
          </mesh>
          {[-1, 1].map((sd) => (
            <mesh key={sd} material={m.strap} position={[0, 0.34, 0.072]} rotation={[0, 0, sd * 0.62]}>
              <boxGeometry args={[0.03, 0.3, 0.012]} />
            </mesh>
          ))}
          <mesh material={m.strap} position={[0, 0.34, 0.081]}>
            <cylinderGeometry args={[0.028, 0.028, 0.012, 20]} />
          </mesh>
          <mesh material={m.badge} position={[0.058, 0.4, 0.078]} rotation={[0, 0.25, 0]}>
            <planeGeometry args={[0.07, 0.07]} />
          </mesh>
          {/* backpack (hangs from its top edge, so a spring can swing it) */}
          <group position={[0, 0.45, -0.11]} {...J('pack', [0, 0, 0])}>
            <group position={[0, -0.45, 0.11]}>
              {/* backpack with a glowing status light */}
              <mesh material={m.accent} position={[0, 0.34, -0.11]}>
                <boxGeometry args={[0.17, 0.22, 0.08]} />
              </mesh>
              <mesh material={m.helmet} position={[-0.05, 0.3, -0.152]}>
                <boxGeometry args={[0.025, 0.12, 0.005]} />
              </mesh>
              {[-1, 1].map((sd) => (
                <mesh key={`bs${sd}`} material={m.strap} position={[0, 0.34, -0.157]} rotation={[0, 0, sd * 0.62]}>
                  <boxGeometry args={[0.03, 0.3, 0.012]} />
                </mesh>
              ))}
              <mesh material={m.strap} position={[0, 0.34, -0.165]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.028, 0.028, 0.012, 20]} />
              </mesh>
              {/* status light, facing backwards, with a small housing */}
              <mesh material={m.dark} position={[0.05, 0.425, -0.158]} rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.026, 0.026, 0.012, 20]} />
              </mesh>
              <mesh material={m.glow} position={[0.05, 0.425, -0.166]}>
                <sphereGeometry args={[0.018, 14, 10]} />
              </mesh>
            </group>
          </group>
          {/* shoulders + arms */}
          <group position={[0, 0.48, 0]}>
            {arm(1, pose.armL)}
            {arm(-1, pose.armR)}
            {/* neck + head */}
            <mesh material={m.limb} position={[0, 0.04, 0]}>
              <cylinderGeometry args={[0.03, 0.035, 0.08, 12]} />
            </mesh>
            <group position={[0, 0.07, 0]} {...J('head', new THREE.Euler((hd.x ?? 0) * D, (hd.y ?? 0) * D, (hd.z ?? 0) * D, 'YXZ'))}>
              <group position={[0, 0.13, 0]}>
                {/* helmet shell */}
                <mesh material={m.helmet} castShadow>
                  <sphereGeometry args={[0.15, 40, 30]} />
                </mesh>
                {/* centre stripe over the top */}
                {/* starts low at the back, runs over the top, stops just above the visor */}
                <mesh material={m.accent} rotation={[0, Math.PI / 2, -0.35]}>
                  <torusGeometry args={[0.151, 0.02, 10, 48, Math.PI * 0.86]} />
                </mesh>
                {/* ear pods with tiny lights */}
                {[-1, 1].map((sd) => (
                  <group key={sd} position={[0.148 * sd, -0.01, 0]} rotation={[0, 0, (Math.PI / 2) * sd]}>
                    <mesh material={m.dark}>
                      <cylinderGeometry args={[0.045, 0.045, 0.03, 20]} />
                    </mesh>
                    <mesh material={m.glow} position={[0, -0.018 * sd * -1, 0]}>
                      <cylinderGeometry args={[0.014, 0.014, 0.01, 12]} />
                    </mesh>
                  </group>
                ))}
                {/* visor: dark glass band with the glowing eyes */}
                <mesh material={visor}>
                  <sphereGeometry args={[0.157, 48, 24, Math.PI / 2 - 1.05, 2.1, 1.12, 0.95]} />
                </mesh>
                {/* visor rim */}
                <mesh material={m.dark} rotation={[0, 0, 0]}>
                  <sphereGeometry args={[0.1585, 48, 4, Math.PI / 2 - 1.08, 2.16, 1.1, 0.025]} />
                </mesh>
                <mesh material={m.dark}>
                  <sphereGeometry args={[0.1585, 48, 4, Math.PI / 2 - 1.08, 2.16, 2.06, 0.025]} />
                </mesh>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
};
