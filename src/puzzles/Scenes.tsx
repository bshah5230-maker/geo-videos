// 3D scenes for puzzle sims. Geometry comes from the simulation file so what you see is exactly
// what was simulated; bodies are posed from recorded frames at sim time st.
import React, {useMemo} from 'react';
import * as THREE from 'three';
import type {SimData} from './types';
import {badgeTex, canvasTex, poseAt} from './data';

const lighten = (hex: string, k: number) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), k).getHexString();
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();

// ------------------------------------------------------------------ shared bits
const checkerTex = () =>
  canvasTex(512, 64, (g) => {
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#1d2433' : '#ffffff';
        g.fillRect(i * 32, j * 32, 32, 32);
      }
  });

const ballTex = (letter: string, color: string) =>
  canvasTex(1024, 512, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 1024, 512);
    g.fillStyle = lighten(color, 0.55);
    g.fillRect(512, 0, 512, 512);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 236, 1024, 40);
    g.font = 'bold 190px "DejaVu Sans", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText(letter, 256, 150);
    g.fillStyle = color;
    g.fillText(letter, 768, 370);
  });

const capTex = (letter: string, color: string) =>
  canvasTex(256, 256, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 14;
    g.beginPath();
    g.arc(128, 128, 100, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = 'bold 130px "DejaVu Sans", Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(letter, 128, 136);
  });

const stripeTex = (color: string) =>
  canvasTex(512, 64, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 512, 64);
    g.fillStyle = lighten(color, 0.6);
    for (let i = 0; i < 4; i++) g.fillRect(i * 128, 0, 40, 64);
  });

const Badge: React.FC<{tex: THREE.Texture; pos: THREE.Vector3; size: number}> = ({tex, pos, size}) => (
  <sprite position={pos} scale={[size, size, size]} renderOrder={10}>
    <spriteMaterial map={tex} depthTest={false} transparent toneMapped={false} />
  </sprite>
);

// ------------------------------------------------------------------ 1. roll race
export const RollRace: React.FC<{sim: SimData; st: number; colors: Record<string, string>; badges: boolean}> = ({sim, st, colors, badges}) => {
  const g = sim.geometry as {angle: number; length: number; back: number; width: number; laneW: number; top: {x: number; y: number; z: number}; wallZ: number; zBottom: number; hy: number};
  const objs = sim.objects as {key: string; shape: string; radius: number; width?: number}[];
  const res = useMemo(() => {
    const th = g.angle;
    const d = new THREE.Vector3(0, -Math.sin(th), Math.cos(th));
    const n = new THREE.Vector3(0, Math.cos(th), Math.sin(th));
    const at = (s: number, up = 0) => new THREE.Vector3(g.top.x, g.top.y, g.top.z).addScaledVector(d, s).addScaledVector(n, up);
    const rampLen = g.length + g.back;
    const rampCenter = at(g.length - rampLen / 2, -g.hy);
    // side wedge under the ramp (triangle prism)
    const tri = new THREE.Shape();
    const H = g.top.y;
    tri.moveTo(-g.back * Math.cos(th), 0);
    tri.lineTo(-g.back * Math.cos(th), H + g.back * Math.sin(th) - 2 * g.hy);
    tri.lineTo(g.zBottom, 0);
    tri.closePath();
    const wedge = new THREE.ExtrudeGeometry(tri, {depth: g.width - 0.04, bevelEnabled: false});
    const checker = checkerTex();
    checker.wrapS = THREE.RepeatWrapping;
    checker.repeat.set(g.width / 0.25, 1);
    const objectsGeo = objs.map((o) => {
      const color = colors[o.key];
      if (o.shape === 'ball') return {geo: new THREE.SphereGeometry(o.radius, 48, 32), mats: [new THREE.MeshStandardMaterial({map: ballTex(o.key, color), roughness: 0.35})]};
      const hw = (o.width ?? 0.2) / 2;
      const cap = new THREE.MeshStandardMaterial({map: capTex(o.key, color), roughness: 0.4});
      const side = new THREE.MeshStandardMaterial({map: stripeTex(color), roughness: 0.4});
      if (o.shape === 'cylinder') return {geo: new THREE.CylinderGeometry(o.radius, o.radius, hw * 2, 64), mats: [side, cap, cap]};
      // ring: thin-walled hoop (lathe of a thin rectangle around the Y axis)
      const wall = 0.016;
      const prof = [new THREE.Vector2(o.radius - wall, -hw), new THREE.Vector2(o.radius, -hw), new THREE.Vector2(o.radius, hw), new THREE.Vector2(o.radius - wall, hw), new THREE.Vector2(o.radius - wall, -hw)];
      const ringGeo = new THREE.LatheGeometry(prof, 72);
      return {geo: ringGeo, mats: [new THREE.MeshStandardMaterial({map: stripeTex(color), roughness: 0.35, side: THREE.DoubleSide})], spokes: color};
    });
    const badgeTexs = objs.map((o) => badgeTex(o.key, colors[o.key]));
    return {at, d, n, rampLen, rampCenter, wedge, checker, objectsGeo, badgeTexs};
  }, [g, objs, colors]);

  const lanes = objs.map((o, i) => (i - (objs.length - 1) / 2) * g.laneW);
  const rot = new THREE.Euler(g.angle, 0, 0);
  return (
    <group>
      {/* ramp */}
      <mesh position={res.rampCenter} rotation={rot} castShadow receiveShadow>
        <boxGeometry args={[g.width, g.hy * 2, res.rampLen]} />
        <meshStandardMaterial color="#fbfcfd" roughness={0.55} />
      </mesh>
      <mesh geometry={res.wedge} position={[g.width / 2 - 0.02, 0, 0]} rotation={[0, -Math.PI / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#dfe4ea" roughness={0.8} side={THREE.DoubleSide} />
      </mesh>
      {objs.map((o, i) => {
        const c = colors[o.key];
        const mid = res.at(g.length / 2 - g.back / 2, 0.002);
        const lead = res.at(-g.back / 2, 0.003);
        return (
          <group key={o.key}>
            <mesh position={[lanes[i], mid.y, mid.z]} rotation={[g.angle - Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[g.laneW * 0.8, res.rampLen]} />
              <meshStandardMaterial color={lighten(c, 0.78)} roughness={0.6} />
            </mesh>
            <mesh position={[lanes[i], lead.y, lead.z]} rotation={[g.angle - Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.34, 0.34]} />
              <meshBasicMaterial map={res.badgeTexs[i]} transparent toneMapped={false} />
            </mesh>
            {/* run-out lane on the floor */}
            <mesh position={[lanes[i], 0.002, (g.zBottom + g.wallZ) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[g.laneW * 0.8, g.wallZ - g.zBottom]} />
              <meshStandardMaterial color={lighten(c, 0.78)} roughness={0.6} />
            </mesh>
          </group>
        );
      })}
      {/* start + finish lines */}
      {(() => {
        const s0 = res.at(0, 0.004);
        const s1 = res.at(g.length, 0.004);
        return (
          <>
            <mesh position={s0} rotation={[g.angle - Math.PI / 2, 0, 0]}>
              <planeGeometry args={[g.width, 0.03]} />
              <meshBasicMaterial color="#1d2433" />
            </mesh>
            <mesh position={s1} rotation={[g.angle - Math.PI / 2, 0, 0]}>
              <planeGeometry args={[g.width, 0.12]} />
              <meshBasicMaterial map={res.checker} toneMapped={false} />
            </mesh>
            {[-1, 1].map((sx) => (
              <mesh key={sx} position={[sx * (g.width / 2 + 0.05), s1.y + 0.35, s1.z]} castShadow>
                <boxGeometry args={[0.04, 0.7, 0.04]} />
                <meshStandardMaterial color="#1d2433" />
              </mesh>
            ))}
            <mesh position={[0, s1.y + 0.7, s1.z]} castShadow>
              <boxGeometry args={[g.width + 0.14, 0.1, 0.03]} />
              <meshBasicMaterial map={res.checker} toneMapped={false} />
            </mesh>
          </>
        );
      })()}
      {/* padded stop wall */}
      <mesh position={[0, 0.25, g.wallZ + 0.1]} castShadow receiveShadow>
        <boxGeometry args={[g.width, 0.5, 0.2]} />
        <meshStandardMaterial color="#cfd6de" roughness={0.9} />
      </mesh>
      {/* rolling objects */}
      {objs.map((o, i) => {
        poseAt(sim, i, st, P, Q);
        const og = res.objectsGeo[i];
        return (
          <group key={o.key}>
            <mesh geometry={og.geo} material={og.mats.length === 1 ? og.mats[0] : og.mats} position={P.clone()} quaternion={Q.clone()} castShadow receiveShadow />
            {og.spokes && (
              <group position={P.clone()} quaternion={Q.clone()}>
                {[0, 1, 2].map((k) => (
                  <mesh key={k} rotation={[0, (k * Math.PI) / 3, 0]}>
                    <boxGeometry args={[o.radius * 1.9, 0.012, 0.012]} />
                    <meshStandardMaterial color="#ffffff" />
                  </mesh>
                ))}
              </group>
            )}
            {badges && <Badge tex={res.badgeTexs[i]} pos={P.clone().add(new THREE.Vector3(0, o.radius + 0.2, 0))} size={0.2} />}
          </group>
        );
      })}
    </group>
  );
};

// ------------------------------------------------------------------ 2. track race
type Track = {key: string; shape: string; x: number; color: string; start: number; pts: [number, number][]; endZ: number};
export const TrackRace: React.FC<{sim: SimData; st: number; colors: Record<string, string>; badges: boolean}> = ({sim, st, colors, badges}) => {
  const g = sim.geometry as {tracks: Track[]; half: number; r: number; Lz: number; H: number};
  const res = useMemo(() => {
    return g.tracks.map((tr) => {
      const c = colors[tr.key];
      const n = tr.pts.length;
      // top surface ribbon
      const pos: number[] = [];
      const idx: number[] = [];
      tr.pts.forEach(([z, y]) => pos.push(-g.half, y, z, g.half, y, z));
      for (let i = 0; i < n - 1; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
      const top = new THREE.BufferGeometry();
      top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      top.setIndex(idx);
      top.computeVertexNormals();
      // rails: thin walls on both sides
      const rails = [-1, 1].map((sx) => {
        const rp: number[] = [];
        const ri: number[] = [];
        tr.pts.forEach(([z, y]) => rp.push(sx * g.half, y - 0.01, z, sx * g.half, y + 0.06, z));
        for (let i = 0; i < n - 1; i++) ri.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
        geo.setIndex(ri);
        geo.computeVertexNormals();
        return geo;
      });
      // profile board under the track (the curve's shape, readable from the side)
      const sh = new THREE.Shape();
      sh.moveTo(tr.pts[0][0], 0);
      tr.pts.forEach(([z, y]) => sh.lineTo(z, y - 0.012));
      sh.lineTo(tr.pts[n - 1][0], 0);
      sh.closePath();
      const board = new THREE.ShapeGeometry(sh, 2);
      return {top, rails, board, c, badge: badgeTex(tr.key, c), ballMat: new THREE.MeshStandardMaterial({map: ballTex(tr.key, c), roughness: 0.35})};
    });
  }, [g, colors]);
  const checker = useMemo(() => {
    const t = checkerTex();
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(2, 1);
    return t;
  }, []);
  return (
    <group>
      {g.tracks.map((tr, i) => {
        const r = res[i];
        poseAt(sim, i, st, P, Q);
        const s0 = tr.pts[tr.start];
        return (
          <group key={tr.key}>
            <group position={[tr.x, 0, 0]}>
              <mesh geometry={r.top} castShadow receiveShadow>
                <meshStandardMaterial color="#fbfcfd" roughness={0.5} side={THREE.DoubleSide} />
              </mesh>
              {r.rails.map((geo, k) => (
                <mesh key={k} geometry={geo} castShadow>
                  <meshStandardMaterial color={r.c} roughness={0.45} side={THREE.DoubleSide} />
                </mesh>
              ))}
              {/* profile boards on both sides of the track */}
              {[-1, 1].map((sx) => (
                <mesh key={sx} geometry={r.board} position={[sx * (g.half + 0.002), 0, 0]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
                  <meshStandardMaterial color={lighten(r.c, 0.72)} roughness={0.7} side={THREE.DoubleSide} transparent opacity={0.55} depthWrite={false} />
                </mesh>
              ))}
              {/* start pad + finish line + end bumper */}
              <mesh position={[0, s0[1] + 0.003, s0[0]]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[g.half * 2, 0.02]} />
                <meshBasicMaterial color="#1d2433" />
              </mesh>
              <mesh position={[0, 0.004, g.Lz]} rotation={[-Math.PI / 2, 0, 0]}>
                <planeGeometry args={[g.half * 2, 0.08]} />
                <meshBasicMaterial map={checker} toneMapped={false} />
              </mesh>
              <mesh position={[0, 0.1, tr.endZ + 0.05]} castShadow>
                <boxGeometry args={[g.half * 2, 0.2, 0.1]} />
                <meshStandardMaterial color="#cfd6de" roughness={0.9} />
              </mesh>
            </group>
            <mesh position={P.clone()} quaternion={Q.clone()} material={r.ballMat} castShadow>
              <sphereGeometry args={[g.r, 40, 28]} />
            </mesh>
            {badges && <Badge tex={r.badge} pos={P.clone().add(new THREE.Vector3(0, g.r + 0.16, 0))} size={0.17} />}
          </group>
        );
      })}
      {/* finish gate across all tracks */}
      {(() => {
        const xs = g.tracks.map((t) => t.x);
        const w = Math.max(...xs) - Math.min(...xs) + g.half * 2 + 0.3;
        return (
          <group position={[0, 0, g.Lz]}>
            {[-1, 1].map((sx) => (
              <mesh key={sx} position={[(sx * w) / 2, 0.45, 0]} castShadow>
                <boxGeometry args={[0.04, 0.9, 0.04]} />
                <meshStandardMaterial color="#1d2433" />
              </mesh>
            ))}
            <mesh position={[0, 0.9, 0]}>
              <boxGeometry args={[w + 0.04, 0.1, 0.03]} />
              <meshBasicMaterial map={checker} toneMapped={false} />
            </mesh>
          </group>
        );
      })()}
    </group>
  );
};

// ------------------------------------------------------------------ 3. growing dominoes
const dominoTex = (color: string) =>
  canvasTex(128, 256, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(255,255,255,0.92)';
    g.fillRect(10, 124, 108, 8);
    for (const [x, y] of [[64, 62], [40, 190], [88, 190]]) {
      g.beginPath();
      g.arc(x, y, 13, 0, Math.PI * 2);
      g.fill();
    }
  });

export const DOMINO_COLORS = ['#ff5a5f', '#ff7f50', '#ffa62b', '#ffd23f', '#8ac926', '#2ec4b6', '#1fa2ff', '#3a86ff', '#6a4cff', '#9b5de5', '#f15bb5', '#ff3c78'];

export const Dominoes: React.FC<{sim: SimData; st: number}> = ({sim, st}) => {
  const dims = (sim.geometry as {dims: {h: number; t: number; w: number; x: number}[]}).dims;
  const mats = useMemo(
    () =>
      dims.map((_, i) => {
        const c = DOMINO_COLORS[i % DOMINO_COLORS.length];
        const face = new THREE.MeshStandardMaterial({map: dominoTex(c), roughness: 0.35});
        const plain = new THREE.MeshStandardMaterial({color: c, roughness: 0.35});
        // box face order: +x, -x, +y, -y, +z, -z  (front/back faces are ±x)
        return [face, face, plain, plain, plain, plain];
      }),
    [dims],
  );
  return (
    <group>
      {dims.map((d, i) => {
        poseAt(sim, i, st, P, Q);
        return (
          <mesh key={i} position={P.clone()} quaternion={Q.clone()} material={mats[i]} castShadow receiveShadow>
            <boxGeometry args={[d.t, d.h, d.w]} />
          </mesh>
        );
      })}
    </group>
  );
};
