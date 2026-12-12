// Daylight stadium for sports-show episodes: coloured lanes, infield, tiered stands with an
// instanced crowd, big screens, sponsor boards (made-up brands), hurdles, hammer gantries, arches.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {ShowConfig} from './types';
import {HAMMER_ARM, HAMMER_PIVOT_Y, laneX} from './choreo';

const canvasTex = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

const mulberry = (a: number) => () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const CROWD_COLORS = ['#e63946', '#f1faee', '#457b9d', '#ffb703', '#fb8500', '#2a9d8f', '#8338ec', '#ff006e', '#06d6a0', '#118ab2', '#ef476f', '#f4a261'];
const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#a0673a'];

export const Stadium: React.FC<{c: ShowConfig; st: number; crowdHype: number; hammerAngles: number[]}> = ({c, st, crowdHype, hammerAngles}) => {
  const W = c.track.lanes * c.track.laneWidth;
  const L = c.track.length;
  const z0 = -40;
  const z1 = L + 40;
  const standX = W / 2 + 7;
  const res = useMemo(() => {
    const rnd = mulberry(7);
    const banner = canvasTex(4096, 128, (g) => {
      const n = c.sponsors.length;
      const bw = 4096 / n;
      const cols = ['#0b3d91', '#ff5a1f', '#00a676', '#ffd23f', '#7b2cbf', '#e5383b'];
      for (let i = 0; i < n; i++) {
        g.fillStyle = cols[i % cols.length];
        g.fillRect(i * bw, 0, bw, 128);
        g.fillStyle = i % cols.length === 3 ? '#1a1a1a' : '#ffffff';
        g.font = 'bold 58px "DejaVu Sans", Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(c.sponsors[i % c.sponsors.length], i * bw + bw / 2, 66);
      }
    });
    banner.wrapS = THREE.RepeatWrapping;
    banner.repeat.set(Math.round((L + 80) / (6 * c.sponsors.length)), 1);
    const screen = canvasTex(1600, 900, (g) => {
      const gr = g.createLinearGradient(0, 0, 1600, 900);
      gr.addColorStop(0, '#1b4fd8');
      gr.addColorStop(1, '#7b2cbf');
      g.fillStyle = gr;
      g.fillRect(0, 0, 1600, 900);
      g.fillStyle = '#ffffff';
      g.font = 'bold 150px "DejaVu Sans", Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(c.title, 800, 380);
      g.font = 'bold 80px "DejaVu Sans", Arial, sans-serif';
      g.fillStyle = '#ffd23f';
      g.fillText(c.heat, 800, 540);
      g.font = '60px "DejaVu Sans", Arial, sans-serif';
      g.fillStyle = '#ffffff';
      g.fillText('AGES 7 TO 70 · ONE TRACK', 800, 680);
    });
    const hurdleTex = canvasTex(256, 32, (g) => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? '#e63946' : '#ffffff';
        g.fillRect(i * 32, 0, 32, 32);
      }
    });
    const stripe = canvasTex(64, 512, (g) => {
      for (let i = 0; i < 16; i++) {
        g.fillStyle = i % 2 ? '#1d3557' : '#ffd23f';
        g.fillRect(0, i * 32, 64, 32);
      }
    });
    // Crowd: two sides × rows × seats, instanced bodies + heads.
    const seats: {x: number; y: number; z: number; c: string; s: string; ph: number; side: number}[] = [];
    for (const side of [-1, 1]) {
      for (let row = 0; row < 14; row++) {
        for (let z = z0 + 2; z < z1; z += 0.75) {
          if (rnd() < 0.12) continue; // empty seats look real
          seats.push({
            x: side * (standX + 1.2 + row * 1.25),
            y: 1.6 + row * 0.85,
            z: z + (rnd() - 0.5) * 0.3,
            c: CROWD_COLORS[Math.floor(rnd() * CROWD_COLORS.length)],
            s: SKIN[Math.floor(rnd() * SKIN.length)],
            ph: rnd() * Math.PI * 2,
            side,
          });
        }
      }
    }
    const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.42, 2, 6);
    const headGeo = new THREE.SphereGeometry(0.15, 8, 6);
    const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({roughness: 0.8}), seats.length);
    const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({roughness: 0.7}), seats.length);
    seats.forEach((p, i) => {
      bodies.setColorAt(i, new THREE.Color(p.c));
      heads.setColorAt(i, new THREE.Color(p.s));
    });
    bodies.frustumCulled = false;
    heads.frustumCulled = false;
    return {banner, screen, hurdleTex, stripe, seats, bodies, heads};
  }, [c, standX, z0, z1]);

  // Crowd motion: gentle sway, jumping when hyped (deterministic in st).
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  res.seats.forEach((p, i) => {
    const bounce = Math.max(0, Math.sin(st * (6 + (i % 5)) + p.ph)) * 0.25 * crowdHype + Math.sin(st * 1.3 + p.ph) * 0.03;
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(st * 1.7 + p.ph) * 0.06);
    m.compose(new THREE.Vector3(p.x, p.y + 0.42 + bounce, p.z), q, one);
    res.bodies.setMatrixAt(i, m);
    m.compose(new THREE.Vector3(p.x, p.y + 0.95 + bounce, p.z), q, one);
    res.heads.setMatrixAt(i, m);
  });
  res.bodies.instanceMatrix.needsUpdate = true;
  res.heads.instanceMatrix.needsUpdate = true;

  const lanes = [];
  for (let i = 0; i < c.track.lanes; i++) {
    lanes.push(
      <mesh key={`l${i}`} position={[laneX(c, i + 1), 0.001, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[c.track.laneWidth, z1 - z0]} />
        <meshStandardMaterial color={c.track.laneColors[i % c.track.laneColors.length]} roughness={0.85} />
      </mesh>,
    );
  }
  const lines = [];
  for (let i = 0; i <= c.track.lanes; i++) {
    lines.push(
      <mesh key={`w${i}`} position={[-W / 2 + i * c.track.laneWidth, 0.004, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.06, z1 - z0]} />
        <meshStandardMaterial color="#ffffff" roughness={0.5} />
      </mesh>,
    );
  }
  return (
    <group>
      {/* infield grass + apron */}
      <mesh position={[0, -0.01, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[standX * 2 + 4, z1 - z0 + 60]} />
        <meshStandardMaterial color="#4caf50" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.0, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[W + 2.4, z1 - z0]} />
        <meshStandardMaterial color="#c4552f" roughness={0.9} />
      </mesh>
      {lanes}
      {lines}
      {/* start + finish lines */}
      {[0, L].map((z) => (
        <mesh key={z} position={[0, 0.006, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[W, 0.12]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
      ))}
      {/* stands, sponsor boards, crowd */}
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * (standX + 9.5), 6, (z0 + z1) / 2]} rotation={[0, 0, side * -0.6]} receiveShadow>
            <boxGeometry args={[26, 0.6, z1 - z0]} />
            <meshStandardMaterial color="#9aa5b1" roughness={0.9} />
          </mesh>
          <mesh position={[side * (standX - 0.05), 0.6, (z0 + z1) / 2]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
            <planeGeometry args={[z1 - z0, 1.2]} />
            <meshStandardMaterial map={res.banner} roughness={0.6} emissive="#ffffff" emissiveMap={res.banner} emissiveIntensity={0.25} />
          </mesh>
          <mesh position={[side * (standX + 0.1), 0.6, (z0 + z1) / 2]}>
            <boxGeometry args={[0.2, 1.2, z1 - z0]} />
            <meshStandardMaterial color="#e8eef5" />
          </mesh>
          {/* big screens */}
          {[L * 0.25, L * 0.8].map((z) => (
            <group key={z} position={[side * (standX + 8), 16.5, z]} rotation={[0, side > 0 ? -Math.PI / 2 + 0.25 : Math.PI / 2 - 0.25, 0]}>
              <mesh position={[0, 0, -0.2]}>
                <boxGeometry args={[13.2, 7.7, 0.3]} />
                <meshStandardMaterial color="#1b1f2a" />
              </mesh>
              <mesh>
                <planeGeometry args={[12.8, 7.2]} />
                <meshBasicMaterial map={res.screen} toneMapped={false} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
      <primitive object={res.bodies} />
      <primitive object={res.heads} />
      {/* hurdles */}
      {c.track.hurdles.map((hz) =>
        Array.from({length: c.track.lanes}, (_, i) => (
          <group key={`${hz}-${i}`} position={[laneX(c, i + 1), 0, hz]}>
            <mesh position={[0, 0.76, 0]} castShadow>
              <boxGeometry args={[c.track.laneWidth * 0.86, 0.1, 0.05]} />
              <meshStandardMaterial map={res.hurdleTex} />
            </mesh>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * c.track.laneWidth * 0.42, 0.38, 0.12]} castShadow>
                <boxGeometry args={[0.04, 0.76, 0.04]} />
                <meshStandardMaterial color="#d9d9d9" metalness={0.6} roughness={0.3} />
              </mesh>
            ))}
            <mesh position={[0, 0.02, 0.2]}>
              <boxGeometry args={[c.track.laneWidth * 0.86, 0.04, 0.4]} />
              <meshStandardMaterial color="#cfcfcf" />
            </mesh>
          </group>
        )),
      )}
      {/* hammer gantries */}
      {c.track.hammers.map((h, k) => {
        const a = hammerAngles[k] ?? 0;
        return (
          <group key={k} position={[0, 0, h.z]}>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * (W / 2 + 3.0), HAMMER_PIVOT_Y / 2 + 0.6, 0]} castShadow>
                <cylinderGeometry args={[0.35, 0.45, HAMMER_PIVOT_Y + 1.2, 16]} />
                <meshStandardMaterial map={res.stripe} />
              </mesh>
            ))}
            <mesh position={[0, HAMMER_PIVOT_Y + 0.9, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.3, 0.3, W + 6.8, 16]} />
              <meshStandardMaterial color="#1d3557" metalness={0.4} roughness={0.4} />
            </mesh>
            <group position={[h.pivotX, HAMMER_PIVOT_Y, 0]} rotation={[0, 0, a]}>
              <mesh position={[0, -HAMMER_ARM / 2, 0]} castShadow>
                <cylinderGeometry args={[0.14, 0.14, HAMMER_ARM, 12]} />
                <meshStandardMaterial map={res.stripe} />
              </mesh>
              <group position={[0, -HAMMER_ARM, 0]}>
                <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
                  <cylinderGeometry args={[0.85, 0.85, 1.9, 28]} />
                  <meshStandardMaterial color="#ff5fa2" roughness={0.45} />
                </mesh>
                {[-1, 1].map((s) => (
                  <mesh key={s} position={[0, 0, s * 0.98]} rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.9, 0.9, 0.12, 28]} />
                    <meshStandardMaterial color="#ffd23f" />
                  </mesh>
                ))}
              </group>
            </group>
          </group>
        );
      })}
      {/* arches */}
      {c.track.arches.map((z, i) => (
        <mesh key={z} position={[0, 0, z]} castShadow>
          <torusGeometry args={[W / 2 + 0.8, 0.45, 16, 48, Math.PI]} />
          <meshStandardMaterial color={i % 2 ? '#22d3ee' : '#ff4fd8'} emissive={i % 2 ? '#22d3ee' : '#ff4fd8'} emissiveIntensity={0.35} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
};

export {canvasTex};
