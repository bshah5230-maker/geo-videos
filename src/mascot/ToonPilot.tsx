// Cartoon character rig (engine part): rubber-hose limbs (one smooth bendy tube per limb, no visible joints),
// big rounded head with a visor-face (eyes, lids, brows, mouth), mitten hands with a thumb, squash & stretch.
// Driven by the same joint quaternions as the motion layer. The DESIGN (colours, badge text) is passed in by the
// caller; nothing character-specific is hard-coded here.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {Joints, PilotDesign} from './StickPilot';
import {drawFace, faceOf, mixFace, FACE_H, FACE_W} from './toonFace';

export type HandShape = 'open' | 'fist' | 'point' | 'thumb' | 'palm';
export type ToonFace = {a: string; b: string; u: number; look?: [number, number]; blink?: number; t?: number};

// rig dimensions (m): ~1.65 m tall, head ~1/3 of the height
export const TOON_RIG = {pelvisY: 0.62, hipX: 0.085, thigh: 0.3, shin: 0.28, ankleToSole: 0.065, shoulderY: 0.33, shoulderX: 0.165, upper: 0.25, fore: 0.23, neckY: 0.4, headC: 0.3};
const R = TOON_RIG;
const HEAD_R = 0.3;

type V3 = [number, number, number];
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M = (p: THREE.Vector3, q?: THREE.Quaternion) => new THREE.Matrix4().compose(p, q ?? new THREE.Quaternion(), v(1, 1, 1));

const Hose: React.FC<{a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; r: number; mat: THREE.Material}> = ({a, b, c, r, mat}) => {
  // quadratic Bezier through the middle joint: smooth rubber-hose bend
  const ctrl = b.clone().multiplyScalar(2).sub(a.clone().add(c).multiplyScalar(0.5));
  const geo = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, ctrl, c), 28, r, 14, false);
  return (
    <>
      <mesh geometry={geo} material={mat} castShadow />
      <mesh material={mat} position={a}>
        <sphereGeometry args={[r, 16, 12]} />
      </mesh>
    </>
  );
};

const Mitten: React.FC<{shape: HandShape; side: 1 | -1; mat: THREE.Material}> = ({shape, side, mat}) => {
  // local frame: -y = along the forearm (fingers), +z = back of the hand when the arm hangs, x = thumb side
  const fist = shape === 'fist' || shape === 'point' || shape === 'thumb';
  return (
    <group>
      <group position={[0, -0.075, 0.0]} userData={{anchor: side === 1 ? 'handL' : 'handR'}} />
      <mesh material={mat} position={[0, -0.075, 0]} scale={fist ? [1, 0.95, 0.95] : [1.05, 1.25, 0.62]} castShadow>
        <sphereGeometry args={[0.075, 20, 16]} />
      </mesh>
      {/* cuff */}
      <mesh material={mat} position={[0, -0.005, 0]} castShadow>
        <cylinderGeometry args={[0.062, 0.055, 0.05, 18]} />
      </mesh>
      {shape === 'point' && (
        <mesh material={mat} position={[0, -0.17, 0.0]} castShadow>
          <capsuleGeometry args={[0.024, 0.09, 6, 12]} />
        </mesh>
      )}
      {shape === 'thumb' ? (
        <mesh material={mat} position={[0, -0.07, 0.085]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <capsuleGeometry args={[0.024, 0.06, 6, 12]} />
        </mesh>
      ) : (
        <mesh material={mat} position={[side * 0.065, -0.055, fist ? 0.03 : 0.0]} rotation={[0, 0, side * (fist ? 0.4 : 0.85)]} castShadow>
          <capsuleGeometry args={[0.023, 0.05, 6, 12]} />
        </mesh>
      )}
    </group>
  );
};

export const ToonPilot: React.FC<{
  design: PilotDesign;
  joints: Joints;
  pelvisPos: V3;
  position?: V3;
  rotationY?: number;
  face: ToonFace;
  hands?: {L: HandShape; R: HandShape};
  squash?: number; // 1 = none; <1 squash, >1 stretch (volume kept)
  breath?: number; // -1..1: the chest (torso shell only) swells a little; head, arms and legs do not move
  shoulderLift?: [number, number];
  bare?: [boolean, boolean]; // [left, right]: that foot has no shoe (bare foot drawn instead)
}> = ({design, joints, pelvisPos, position = [0, 0, 0], rotationY = 0, face, hands = {L: 'open', R: 'open'}, squash = 1, shoulderLift = [0, 0], bare = [false, false], breath = 0}) => {
  const m = useMemo(
    () => ({
      suit: new THREE.MeshStandardMaterial({color: design.limb, roughness: 0.55}),
      accent: new THREE.MeshStandardMaterial({color: design.accent, roughness: 0.4}),
      glove: new THREE.MeshStandardMaterial({color: design.accent, roughness: 0.38, emissive: new THREE.Color(design.accent), emissiveIntensity: 0.18}),
      boot: new THREE.MeshStandardMaterial({color: design.accent, roughness: 0.45}),
      foot: new THREE.MeshStandardMaterial({color: design.helmet, roughness: 0.4}),
      dark: new THREE.MeshStandardMaterial({color: design.accentDark, roughness: 0.45}),
      strap: new THREE.MeshStandardMaterial({color: design.strap, roughness: 0.3, metalness: 0.35}),
      helmet: new THREE.MeshPhysicalMaterial({color: design.helmet, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15}),
      light: new THREE.MeshStandardMaterial({color: '#7dfcff', emissive: new THREE.Color('#7dfcff'), emissiveIntensity: 2}),
    }),
    [design],
  );
  // face canvas (one per character)
  const fc = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = FACE_W;
    c.height = FACE_H;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    // rounded visor outline (alpha): a soft rounded rectangle, wider than tall
    const ac = document.createElement('canvas');
    ac.width = FACE_W;
    ac.height = FACE_H;
    const ag = ac.getContext('2d')!;
    ag.fillStyle = '#000';
    ag.fillRect(0, 0, FACE_W, FACE_H);
    ag.fillStyle = '#fff';
    ag.beginPath();
    ag.roundRect(70, 40, FACE_W - 140, FACE_H - 70, 210);
    ag.fill();
    const at = new THREE.CanvasTexture(ac);
    const gl = (design as {visorGloss?: number}).visorGloss ?? 1;   // 1 = glossy visor; lower = less glare over the face
    const mat = new THREE.MeshPhysicalMaterial({color: design.visor, roughness: 0.12 + (1 - gl) * 0.55, clearcoat: gl, clearcoatRoughness: 0.05 + (1 - gl) * 0.5, emissive: new THREE.Color('#ffffff'), emissiveMap: t, emissiveIntensity: design.faceGlow ?? 1.25, alphaMap: at, transparent: true, alphaTest: 0.5});
    // the rim: same outline, slightly larger, in the accent colour
    const rc = document.createElement('canvas');
    rc.width = FACE_W;
    rc.height = FACE_H;
    const rg = rc.getContext('2d')!;
    rg.fillStyle = '#000';
    rg.fillRect(0, 0, FACE_W, FACE_H);
    rg.fillStyle = '#fff';
    rg.beginPath();
    rg.roundRect(48, 20, FACE_W - 96, FACE_H - 34, 226);
    rg.fill();
    const rim = new THREE.MeshStandardMaterial({color: design.accentDark, roughness: 0.4, alphaMap: new THREE.CanvasTexture(rc), transparent: true, alphaTest: 0.5});
    return {c, t, mat, rim};
  }, [design.visor, design.faceGlow]);
  {
    const g = fc.c.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, FACE_W, FACE_H);
    const f = mixFace(faceOf(face.a), faceOf(face.b), face.u);
    drawFace(g, f, {ink: design.eyes, bg: '#000', look: face.look, blink: face.blink, t: face.t});
    fc.t.needsUpdate = true;
  }
  const badgeTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = design.strap;
    g.beginPath();
    for (let k = 0; k < 6; k++) g.lineTo(64 + 60 * Math.cos((Math.PI / 3) * k), 64 + 60 * Math.sin((Math.PI / 3) * k));
    g.fill();
    g.fillStyle = design.accentDark;
    g.font = 'bold 62px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(design.badge, 64, 68);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [design]);
  const shapes = useMemo(() => {
    // torso: a rounded bean (lathe), vest band over the chest
    const prof = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 40);
    const torso = prof([[0.001, -0.09], [0.1, -0.08], [0.165, -0.02], [0.185, 0.1], [0.18, 0.24], [0.15, 0.36], [0.08, 0.43], [0.001, 0.44]]);
    const vest = prof([[0.172, 0.05], [0.192, 0.1], [0.188, 0.24], [0.158, 0.36], [0.09, 0.425]]);
    // radius of the vest surface at height y (same profile as the vest)
    const vp: [number, number][] = [[0.172, 0.05], [0.192, 0.1], [0.188, 0.24], [0.158, 0.36], [0.09, 0.425]];
    const rad = (y: number) => {
      for (let k = 0; k < vp.length - 1; k++) if (y <= vp[k + 1][1]) return vp[k][0] + ((vp[k + 1][0] - vp[k][0]) * (y - vp[k][1])) / (vp[k + 1][1] - vp[k][1]);
      return vp[vp.length - 1][0];
    };
    const straps: THREE.TubeGeometry[] = [];
    for (const fz of [1, -1])
      for (const s2 of [1, -1]) {
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 14; k++) {
          const u = k / 14;
          const y = 0.385 + (0.06 - 0.385) * u;
          const x = s2 * (0.115 - 0.23 * u);
          const r = rad(y) + 0.008;
          const z = fz * Math.sqrt(Math.max(0.0001, r * r - x * x));
          pts.push(new THREE.Vector3(x, y, z));
        }
        straps.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.014, 8, false));
      }
    return {torso, vest, straps};
  }, []);

  // ---- forward kinematics (character-local)
  const pel = M(v(...pelvisPos), joints.pelvis);
  const chest = pel.clone().multiply(M(v(), joints.spine));
  const P = (mat: THREE.Matrix4, p: THREE.Vector3) => p.clone().applyMatrix4(mat);
  const arm = (side: 1 | -1) => {
    const sh = chest.clone().multiply(M(v(R.shoulderX * side, R.shoulderY + shoulderLift[side === 1 ? 0 : 1], 0), side === 1 ? joints.shoulderL : joints.shoulderR));
    const el = sh.clone().multiply(M(v(0, -R.upper, 0), side === 1 ? joints.elbowL : joints.elbowR));
    const wr = el.clone().multiply(M(v(0, -R.fore, 0), side === 1 ? joints.wristL : joints.wristR));
    return {S: P(sh, v()), E: P(el, v()), W: P(wr, v()), wr};
  };
  const leg = (side: 1 | -1) => {
    const hp = pel.clone().multiply(M(v(R.hipX * side, -0.02, 0), side === 1 ? joints.hipL : joints.hipR));
    const kn = hp.clone().multiply(M(v(0, -R.thigh, 0), side === 1 ? joints.kneeL : joints.kneeR));
    const an = kn.clone().multiply(M(v(0, -R.shin, 0), side === 1 ? joints.ankleL : joints.ankleR));
    return {S: P(hp, v()), E: P(kn, v()), W: P(an, v()), an};
  };
  const aL = arm(1);
  const aR = arm(-1);
  const lL = leg(1);
  const lR = leg(-1);
  const headM = chest.clone().multiply(M(v(0, R.neckY, 0), joints.head));
  const dec = (mt: THREE.Matrix4) => {
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    mt.decompose(p, q, new THREE.Vector3());
    return {position: p, quaternion: q};
  };
  const sq = Math.max(0.6, Math.min(1.5, squash));
  return (
    <group position={position} rotation={[0, rotationY, 0]} scale={[1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)]}>
      {/* legs (rubber hose) + boots */}
      {[lL, lR].map((l, i) => (
        <group key={`l${i}`}>
          <Hose a={l.S} b={l.E} c={l.W} r={0.058} mat={m.suit} />
          <group {...dec(l.an)}>
            {bare[i] ? (
              <mesh material={m.foot} position={[0, -0.035, 0.04]} scale={[0.85, 0.55, 1.35]} castShadow>
                <sphereGeometry args={[0.07, 20, 16]} />
              </mesh>
            ) : (<>
            <mesh material={m.boot} position={[0, -0.03, 0.05]} scale={[1, 0.72, 1.55]} castShadow>
              <sphereGeometry args={[0.085, 20, 16]} />
            </mesh>
            <mesh material={m.dark} position={[0, -0.055, 0.05]} scale={[1.04, 0.25, 1.58]}>
              <sphereGeometry args={[0.085, 20, 12]} />
            </mesh>
            </>)}
          </group>
        </group>
      ))}
      {/* torso */}
      <group {...dec(chest)}>
        <group scale={[1 + 0.014 * breath, 1 + 0.004 * breath, 1 + 0.02 * breath]}>
          <mesh geometry={shapes.torso} material={m.suit} castShadow />
          <mesh geometry={shapes.vest} material={m.accent} castShadow />
          {shapes.straps.map((geo, k) => (
            <mesh key={k} geometry={geo} material={m.strap} />
          ))}
        </group>
        {/* belt */}
        <mesh material={m.dark} position={[0, 0.0, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.172, 0.028, 10, 40]} />
        </mesh>
        {/* tie points on the sides of the belt (left = +x) */}
        <group position={[0.188, 0, 0.02]} userData={{anchor: 'beltL'}} />
        <group position={[-0.188, 0, 0.02]} userData={{anchor: 'beltR'}} />
        <mesh material={m.strap} position={[0, 0.0, 0.198]} userData={{anchor: 'belt'}}>
          <boxGeometry args={[0.07, 0.05, 0.02]} />
        </mesh>
        {/* (X-harness: drawn with the chest above, so it breathes with it) */}
        {/* badge */}
        <mesh position={[0.075, 0.315, 0.178]} rotation={[-0.25, 0.4, 0]}>
          <circleGeometry args={[0.055, 6]} />
          <meshStandardMaterial map={badgeTex} roughness={0.3} metalness={0.4} />
        </mesh>
        {/* backpack (springy) */}
        <group position={[0, 0.36, -0.17]} quaternion={joints.pack ?? new THREE.Quaternion()}>
          <mesh material={m.accent} position={[0, -0.13, -0.07]} castShadow>
            <capsuleGeometry args={[0.1, 0.12, 8, 16]} />
          </mesh>
          <mesh material={m.light} position={[0, -0.06, -0.165]}>
            <sphereGeometry args={[0.022, 12, 10]} />
          </mesh>
        </group>
        {/* neck */}
        <mesh material={m.suit} position={[0, R.neckY - 0.02, 0]}>
          <cylinderGeometry args={[0.07, 0.09, 0.08, 18]} />
        </mesh>
      </group>
      {/* arms (rubber hose) + mittens */}
      {[aL, aR].map((a, i) => {
        const side = (i === 0 ? 1 : -1) as 1 | -1;
        return (
          <group key={`a${i}`}>
            <Hose a={a.S} b={a.E} c={a.W} r={0.045} mat={m.suit} />
            <group {...dec(a.wr)}>
              <Mitten shape={(i === 0 ? hands.L : hands.R) ?? 'open'} side={side} mat={m.glove} />
            </group>
          </group>
        );
      })}
      {/* head: helmet, stripe, ear pods, visor-face */}
      <group {...dec(headM)}>
        <group position={[0, HEAD_R + 0.02, 0]} scale={design.head?.scale ?? [1, 1, 1]} userData={{anchor: 'head'}}>
          <mesh material={m.helmet} castShadow>
            <sphereGeometry args={[HEAD_R, 48, 36]} />
          </mesh>
          {design.head?.stripe !== false && (
            // stripe: an even band along the centre line, from low at the back over the top to just above the visor
            <mesh material={m.accent} rotation={[0, 0, Math.PI / 2]}>
              <sphereGeometry args={[HEAD_R + 0.004, 48, 4, 2.3, 2.75, Math.PI / 2 - 0.13, 0.26]} />
            </mesh>
          )}
          {(design.head?.pods ?? 'round') === 'round' &&
            [1, -1].map((s) => (
              <mesh key={s} material={m.accent} position={[s * (HEAD_R - 0.01), -0.02, 0]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.085, 0.085, 0.07, 24]} />
              </mesh>
            ))}
          {design.head?.pods === 'wing' &&
            [1, -1].map((s) => (
              // swept-back ear wings
              <mesh key={s} material={m.accent} position={[s * (HEAD_R - 0.005), 0.0, -0.06]} rotation={[0.5, 0, s * 0.25]} scale={[0.35, 1, 1.9]}>
                <sphereGeometry args={[0.08, 20, 14]} />
              </mesh>
            ))}
          {design.head?.goggles && (
            // aviator goggles pushed up on the forehead, strap round the helmet
            <group position={[0, 0.236, 0.118]} rotation={[-1.12, 0, 0]}>
              <mesh material={m.dark} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.27]}>
                <torusGeometry args={[HEAD_R * 0.9, 0.02, 10, 60]} />
              </mesh>
              {[1, -1].map((s) => (
                <group key={s} position={[s * 0.095, 0, 0.02]} rotation={[0, s * 0.28, 0]}>
                  <mesh material={m.strap}>
                    <torusGeometry args={[0.075, 0.022, 12, 32]} />
                  </mesh>
                  <mesh position={[0, 0, 0.004]}>
                    <circleGeometry args={[0.068, 32]} />
                    <meshPhysicalMaterial color={design.head!.goggles} roughness={0.08} clearcoat={1} emissive={design.head!.goggles} emissiveIntensity={0.25} />
                  </mesh>
                </group>
              ))}
              <mesh material={m.strap} position={[0, 0, 0.01]}>
                <boxGeometry args={[0.06, 0.03, 0.03]} />
              </mesh>
            </group>
          )}
          {design.head?.fin && (
            <mesh material={m.accent} position={[0, HEAD_R - 0.02, -0.08]} rotation={[0, Math.PI / 2, 0]}>
              <extrudeGeometry
                args={[
                  (() => {
                    const sh = new THREE.Shape();
                    sh.moveTo(-0.16, 0);
                    sh.quadraticCurveTo(-0.02, 0.06, 0.12, 0.17);
                    sh.quadraticCurveTo(0.2, 0.1, 0.2, 0);
                    sh.lineTo(-0.16, 0);
                    return sh;
                  })(),
                  {depth: 0.03, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3},
                ]}
              />
            </mesh>
          )}
          {design.head?.antenna && (
            <group position={[0.12, HEAD_R - 0.04, -0.05]} rotation={[-0.25, 0, -0.35]}>
              <mesh material={m.strap} position={[0, 0.09, 0]}>
                <cylinderGeometry args={[0.009, 0.012, 0.18, 10]} />
              </mesh>
              <mesh position={[0, 0.19, 0]}>
                <sphereGeometry args={[0.03, 16, 12]} />
                <meshStandardMaterial color={design.head!.antenna} emissive={design.head!.antenna} emissiveIntensity={1.6} />
              </mesh>
            </group>
          )}
          <mesh material={fc.rim}>
            <sphereGeometry args={[HEAD_R + 0.003, 64, 40, Math.PI / 2 - 1.12, 2.24, 0.78, 1.42]} />
          </mesh>
          <mesh material={fc.mat}>
            <sphereGeometry args={[HEAD_R + 0.007, 64, 40, Math.PI / 2 - 1.12, 2.24, 0.78, 1.42]} />
          </mesh>
        </group>
      </group>
    </group>
  );
};
