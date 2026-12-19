// Full-scale architectural test chamber (our own design): a tall room of large recessed wall
// panels, a raised plinth band, vertical light slots, coffered ceiling and a big tiled floor.
// Colours come from the episode's look palette, so every chamber mood is different.
// Lights in the room stay below the bloom threshold: only objects / trails may glow.
import React, {useMemo} from 'react';
import * as THREE from 'three';

export type ChamberLook = {
  wall: string; // main wall colour
  panel: string; // recessed panel colour
  groove: string; // gaps between panels, floor tile lines
  floor: string;
  strip: string; // light slots (warm or cool light)
  trim: string; // plinth band and ledges
};

const tileTex = (base: string, line: string) => {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  g.strokeStyle = line;
  g.lineWidth = 6;
  g.strokeRect(3, 3, 506, 506);
  g.lineWidth = 2;
  g.globalAlpha = 0.5;
  g.strokeRect(128, 128, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
};

// room around the action centre cx, cz; back wall at zBack; width W, height H
export const Chamber: React.FC<{look: ChamberLook; cx: number; zBack: number; W?: number; H?: number; D?: number}> = ({look, cx, zBack, W = 9, H = 6, D = 10}) => {
  const res = useMemo(() => {
    // a bright room: surfaces carry some of their own colour as soft self-light (kept below bloom)
    const m = (c: string, rough = 0.85) => new THREE.MeshStandardMaterial({color: c, roughness: rough, metalness: 0, emissive: new THREE.Color(c), emissiveIntensity: 0.35});
    const floorTex = tileTex(look.floor, look.groove);
    floorTex.repeat.set(W / 1.2, D / 1.2);
    return {
      wall: m(look.wall),
      panel: m(look.panel, 0.9),
      groove: m(look.groove),
      trim: m(look.trim, 0.6),
      floor: new THREE.MeshStandardMaterial({map: floorTex, roughness: 0.75, emissive: new THREE.Color(look.floor), emissiveIntensity: 0.25}),
      strip: new THREE.MeshBasicMaterial({color: new THREE.Color(look.strip).multiplyScalar(0.92)}), // < 1: no bloom
    };
  }, [look, W, D]);
  const zFront = zBack + D;
  const zMid = (zBack + zFront) / 2;
  // back wall: 4 × 3 grid of recessed panels with grooves
  const cols = 4;
  const rows = 3;
  const pw = W / cols;
  const ph = (H - 0.6) / rows;
  const panels: React.ReactNode[] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++)
      panels.push(
        <mesh key={`p${i}${j}`} material={res.panel} position={[cx - W / 2 + pw * (i + 0.5), 0.6 + ph * (j + 0.5), zBack + 0.03]}>
          <boxGeometry args={[pw - 0.08, ph - 0.08, 0.04]} />
        </mesh>,
      );
  // light slots between panel columns
  const slots = [1, 2, 3].map((i) => (
    <mesh key={`s${i}`} material={res.strip} position={[cx - W / 2 + pw * i, 0.6 + (H - 0.6) / 2, zBack + 0.06]}>
      <boxGeometry args={[0.05, H - 1.0, 0.02]} />
    </mesh>
  ));
  return (
    <group>
      {/* floor */}
      <mesh material={res.floor} rotation={[-Math.PI / 2, 0, 0]} position={[cx, -0.001, zMid]} receiveShadow>
        <planeGeometry args={[W, D]} />
      </mesh>
      {/* back wall + groove backing */}
      <mesh material={res.groove} position={[cx, H / 2, zBack - 0.02]}>
        <boxGeometry args={[W, H, 0.04]} />
      </mesh>
      {panels}
      {slots}
      {/* plinth band along the bottom of the back wall */}
      <mesh material={res.trim} position={[cx, 0.3, zBack + 0.08]}>
        <boxGeometry args={[W, 0.6, 0.16]} />
      </mesh>
      <mesh material={res.strip} position={[cx, 0.61, zBack + 0.165]}>
        <boxGeometry args={[W, 0.025, 0.01]} />
      </mesh>
      {/* side walls with a tall slot each */}
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh material={res.wall} position={[cx + (sd * W) / 2, H / 2, zMid]}>
            <boxGeometry args={[0.1, H, D]} />
          </mesh>
          <mesh material={res.trim} position={[cx + sd * (W / 2 - 0.08), 0.3, zMid]}>
            <boxGeometry args={[0.16, 0.6, D]} />
          </mesh>
          <mesh material={res.strip} position={[cx + sd * (W / 2 - 0.06), H / 2, zBack + 1.5]}>
            <boxGeometry args={[0.02, H - 1.2, 0.06]} />
          </mesh>
        </group>
      ))}
      {/* coffered ceiling */}
      <mesh material={res.wall} position={[cx, H, zMid]}>
        <boxGeometry args={[W, 0.1, D]} />
      </mesh>
      {[-1.5, 0, 1.5].map((dx) => (
        <mesh key={dx} material={res.strip} position={[cx + dx * (W / 4), H - 0.06, zMid - 1]}>
          <boxGeometry args={[W / 5, 0.02, 1.2]} />
        </mesh>
      ))}
    </group>
  );
};
