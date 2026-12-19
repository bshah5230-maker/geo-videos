// Full-scale loop track for the cinematic hall: a steel deck ribbon with silver side rails, cross ties and
// support columns, the start tower's hazard edge, and a level line marking the loop's top (honest set-up cue).
import React, {useMemo} from 'react';
import * as THREE from 'three';

export type LoopTrackData = {pts: [number, number, number][]; width: number; R: number; startSurface: number};

const labelTex = (txt: string) => {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(8,14,30,0.75)';
  g.beginPath();
  g.roundRect(4, 14, 504, 100, 26);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = 5;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = 'bold 66px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(txt, 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

const signTex = (txt: string) => {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 200;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(6,12,28,0.82)';
  g.beginPath();
  g.roundRect(6, 10, 1012, 180, 40);
  g.fill();
  g.strokeStyle = '#ffffff';
  g.lineWidth = 8;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = 'bold 92px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(txt, 512, 104);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

export const LoopTrack: React.FC<{data: LoopTrackData; towerX: number; premise?: string}> = ({data, towerX, premise}) => {
  const res = useMemo(() => {
    const {pts, width} = data;
    const w = width / 2;
    // deck: top + bottom ribbons with a small thickness along the track normal (left of travel in x-y)
    const n = pts.length;
    const normals = pts.map((p, k) => {
      const a = pts[Math.max(0, k - 1)];
      const b = pts[Math.min(n - 1, k + 1)];
      const tx = b[0] - a[0];
      const ty = b[1] - a[1];
      const l = Math.hypot(tx, ty) || 1;
      return [-ty / l, tx / l];
    });
    const ribbon = (off: number) => {
      const pos: number[] = [];
      const idx: number[] = [];
      pts.forEach(([x, y, z], k) => {
        const [nx, ny] = normals[k];
        pos.push(x + nx * off, y + ny * off, z - w, x + nx * off, y + ny * off, z + w);
      });
      for (let k = 0; k < n - 1; k++) idx.push(2 * k, 2 * k + 1, 2 * k + 2, 2 * k + 1, 2 * k + 3, 2 * k + 2);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      return geo;
    };
    const rail = (side: number) =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(pts.map(([x, y, z], k) => new THREE.Vector3(x + normals[k][0] * 0.12, y + normals[k][1] * 0.12, z + side * (w + 0.02)))),
        n * 2,
        0.12,
        8,
        false,
      );
    const ties: {p: THREE.Vector3; q: THREE.Quaternion}[] = [];
    let acc = 0;
    for (let k = 1; k < n; k++) {
      acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      if (acc < 1.2) continue;
      acc = 0;
      const [x, y, z] = pts[k];
      const ang = Math.atan2(normals[k][1], normals[k][0]) - Math.PI / 2;
      ties.push({p: new THREE.Vector3(x - normals[k][0] * 0.12, y - normals[k][1] * 0.12, z), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, ang))});
    }
    // support columns under the approach + loop bottom + exit (every ~3 m where the deck is above 1 m)
    const cols: [number, number, number][] = [];
    let last = -1e9;
    pts.forEach(([x, y, z]) => {
      if (y > 1.2 && Math.abs(x - last) > 3 && (x < -data.R - 0.5 || x > data.R + 0.5)) {
        cols.push([x, y, z]);
        last = x;
      }
    });
    return {
      top: ribbon(0),
      bottom: ribbon(-0.22),
      rails: [rail(-1), rail(1)],
      ties,
      cols,
      deck: new THREE.MeshStandardMaterial({color: '#6f7f99', roughness: 0.45, metalness: 0.5, emissive: new THREE.Color('#33415a'), emissiveIntensity: 0.6, side: THREE.DoubleSide}),
      under: new THREE.MeshStandardMaterial({color: '#4a5870', roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide}),
      railMat: new THREE.MeshBasicMaterial({color: new THREE.Color('#eef4ff').multiplyScalar(0.98), toneMapped: false}), // bright rails: the loop reads on a phone
      tieMat: new THREE.MeshStandardMaterial({color: '#151c28', roughness: 0.6, metalness: 0.4}),
      colMat: new THREE.MeshStandardMaterial({color: '#3a4a63', roughness: 0.4, metalness: 0.7}),
      line: new THREE.MeshBasicMaterial({color: new THREE.Color('#f4f7ff').multiplyScalar(0.9), toneMapped: false}),
      label: new THREE.MeshBasicMaterial({map: labelTex('LOOP TOP'), transparent: true, toneMapped: false, depthWrite: false}),
      startLabel: new THREE.MeshBasicMaterial({map: labelTex('START'), transparent: true, toneMapped: false, depthWrite: false}),
    };
  }, [data]);
  const H = data.startSurface;
  const top = 2 * data.R;
  const premiseRes = useMemo(() => (premise ? {sign: new THREE.MeshBasicMaterial({map: signTex(premise), transparent: true, toneMapped: false, depthTest: false, depthWrite: false}), dash: new THREE.MeshBasicMaterial({color: new THREE.Color('#ffffff').multiplyScalar(1.6), toneMapped: false})} : null), [premise]);
  const dashes: number[] = [];
  if (premiseRes) for (let x = towerX + 1.2; x < data.R + 1.5; x += 1.6) dashes.push(x);
  return (
    <group>
      <mesh geometry={res.top} material={res.deck} receiveShadow castShadow />
      <mesh geometry={res.bottom} material={res.under} />
      {res.rails.map((g, k) => (
        <mesh key={k} geometry={g} material={res.railMat} castShadow />
      ))}
      {res.ties.map((t, k) => (
        <mesh key={k} material={res.tieMat} position={t.p} quaternion={t.q}>
          <boxGeometry args={[0.18, 0.12, data.width + 0.3]} />
        </mesh>
      ))}
      {res.cols.map(([x, y, z], k) => (
        <mesh key={k} material={res.colMat} position={[x, (y - 0.25) / 2, z]}>
          <boxGeometry args={[0.35, Math.max(0.1, y - 0.25), 0.35]} />
        </mesh>
      ))}
      {/* loop base: twin footings under the loop bottom */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} material={res.colMat} position={[sd * 1.2, 0.15, -1.3]}>
          <boxGeometry args={[0.8, 0.3, 4.4]} />
        </mesh>
      ))}
      {premiseRes && (
        <group>
          {/* glowing dashed line at the START height, running right over the loop top */}
          {dashes.map((x) => (
            <mesh key={x} material={premiseRes.dash} position={[x + 0.5, H, 1.4]}>
              <boxGeometry args={[1.0, 0.22, 0.22]} />
            </mesh>
          ))}
        </group>
      )}
      {/* level line at the loop top, from the tower to the loop (shows the start is higher) */}
      <mesh material={res.line} position={[(towerX + 1.8 - data.R) / 2, top, 1.2]}>
        <boxGeometry args={[Math.abs(-data.R - (towerX + 1.8)) + 2 * data.R + 1, 0.06, 0.06]} />
      </mesh>
      {premiseRes && <mesh material={res.label} position={[(towerX - data.R) / 2 + 1, top - 1.1, 1.25]}>
        <planeGeometry args={[6.4, 1.6]} />
      </mesh>}
      {premiseRes && <mesh material={res.startLabel} position={[towerX + 0.4, H + 2.1, 1.8]}>
        <planeGeometry args={[4.8, 1.2]} />
      </mesh>}
    </group>
  );
};
