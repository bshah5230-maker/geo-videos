// MapStory: reusable "maps that move" renderer.
// Feed it a story JSON (see src/map/types.ts and examples/map-demo.json):
// rivers drawing on, coastlines/lakes morphing, routes, moving ships/trains,
// distance counters, markers, captions and source cards, with a camera that glides.
import React, {useEffect, useMemo, useState} from 'react';
import {geoPath} from 'd3-geo';
// @ts-expect-error flubber ships without types
import {interpolate as flubberInterpolate} from 'flubber';
import {
  AbsoluteFill,
  Audio,
  CalculateMetadataFunction,
  continueRender,
  delayRender,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  cameraAt,
  fadeIn,
  haversineKm,
  makeProjection,
  partialPolyline,
  pointAlong,
  polyD,
  progress,
  smoothLine,
  clockwise,
  toScreen,
} from './geo';
import type {LonLat, MapStoryProps} from './types';

const DEFAULT_STYLE = {
  projection: 'mercator' as const,
  background: '#0e1a24',
  land: '#24303a',
  coast: '#5b6b78',
  river: '#4fa3d9',
  riverWidth: 2.4,
  lake: '#0e1a24',
  border: '#3c4955',
  text: '#f3efe6',
  accent: '#f2b134',
  font: "'Inter', 'DejaVu Sans', 'Helvetica Neue', Arial, sans-serif",
};

type GeoData = {
  land: GeoJSON.FeatureCollection;
  lakes: GeoJSON.FeatureCollection;
  rivers: GeoJSON.FeatureCollection;
  countries: GeoJSON.FeatureCollection;
  credit: string;
};

export const calculateMapMetadata: CalculateMetadataFunction<MapStoryProps> = ({props}) => ({
  durationInFrames: props.durationInFrames,
  fps: props.fps ?? 30,
  width: props.width ?? 1920,
  height: props.height ?? 1080,
});

const useGeoData = (name: string) => {
  const [data, setData] = useState<GeoData | null>(null);
  const [handle] = useState(() => delayRender(`map data ${name}`));
  useEffect(() => {
    fetch(staticFile(`generated/${name}.json`))
      .then((r) => {
        if (!r.ok) throw new Error(`Missing public/generated/${name}.json — run: node tools/mapdata.mjs <story.json>`);
        return r.json();
      })
      .then((d) => {
        setData(d);
        continueRender(handle);
      })
      .catch((e) => {
        console.error(e);
        throw e;
      });
  }, [name, handle]);
  return data;
};

export const MapStory: React.FC<MapStoryProps> = (props) => {
  const frame = useCurrentFrame();
  const {width: W, height: H} = useVideoConfig();
  const s = {...DEFAULT_STYLE, ...props.style};
  const geo = useGeoData(props.data);
  const proj = useMemo(() => makeProjection(props.bbox, W, H, s.projection), [props.bbox, W, H, s.projection]);
  const path = useMemo(() => geoPath(proj), [proj]);

  // Static layers are projected once; the camera is just an SVG transform.
  const base = useMemo(() => {
    if (!geo) return null;
    const wanted = new Set((props.rivers?.names ?? []).map((n) => n.toLowerCase()));
    const riverFeatures = props.hideAllRivers
      ? []
      : geo.rivers.features.filter((f) => !props.rivers || wanted.has(String(f.properties?.name).toLowerCase()));
    return {
      land: path(geo.land) ?? '',
      lakes: path(geo.lakes) ?? '',
      borders: path(geo.countries) ?? '',
      rivers: riverFeatures.map((f) => path(f) ?? '').join(' '),
    };
  }, [geo, path, props.rivers, props.hideAllRivers]);

  // Morphing outlines: one flubber interpolator per keyframe pair, built once.
  const areaMorphs = useMemo(
    () =>
      (props.areas ?? []).map((a) => {
        const ds = a.keyframes.map((k) => path({type: 'Polygon', coordinates: [(() => { const r = clockwise(k.coords); return [...r, r[0]]; })()]}) ?? '');
        const fns = ds.slice(1).map((d, i) => flubberInterpolate(ds[i], d, {maxSegmentLength: 4}));
        return {ds, fns};
      }),
    [props.areas, path],
  );

  const cam = cameraAt(frame, props.camera, proj);
  const scr = (ll: LonLat) => {
    const [x, y] = proj(ll) as [number, number];
    return toScreen(x, y, cam, W, H);
  };
  const camTransform = `translate(${W / 2},${H / 2}) scale(${cam.k}) translate(${-cam.cx},${-cam.cy})`;
  const riverOpacity = props.rivers?.show ? fadeIn(frame, props.rivers.show, 15) : 1;

  return (
    <AbsoluteFill style={{background: s.background, fontFamily: s.font, color: s.text}}>
      {props.music ? <Audio src={staticFile(props.music.file)} volume={props.music.volume ?? 0.6} /> : null}
      <svg width={W} height={H} style={{position: 'absolute'}}>
        <defs>
          <filter id="glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Base map in projected space */}
        {base ? (
          <g transform={camTransform}>
            <path d={base.land} fill={s.land} stroke={s.coast} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            <path d={base.borders} fill="none" stroke={s.border} strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            <path d={base.lakes} fill={s.lake} stroke={s.coast} strokeWidth={0.8} vectorEffect="non-scaling-stroke" />
            <path
              d={base.rivers}
              fill="none"
              stroke={props.rivers?.color ?? s.river}
              strokeWidth={props.rivers?.width ?? s.riverWidth}
              opacity={riverOpacity}
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            {(props.areas ?? []).map((a, i) => {
              const op = fadeIn(frame, a.show, 15) * (a.opacity ?? 1);
              if (op <= 0) return null;
              const {ds, fns} = areaMorphs[i];
              const ks = a.keyframes;
              let d = ds[0];
              if (frame >= ks[ks.length - 1].frame) d = ds[ds.length - 1];
              else
                for (let j = 0; j < ks.length - 1; j++) {
                  if (frame >= ks[j].frame && frame < ks[j + 1].frame) {
                    d = fns[j](progress(frame, [ks[j].frame, ks[j + 1].frame]));
                    break;
                  }
                }
              return (
                <path
                  key={a.id}
                  d={d}
                  fill={a.fill ?? s.background}
                  stroke={a.stroke ?? s.coast}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  opacity={op}
                />
              );
            })}
          </g>
        ) : null}

        {/* Overlays in screen space (crisp at any zoom) */}
        {(props.paths ?? []).map((p) => {
          const t = progress(frame, p.draw);
          if (t <= 0) return null;
          const op = p.fade ? 1 - progress(frame, p.fade) : 1;
          if (op <= 0) return null;
          const ll = p.smooth ? smoothLine(p.coords) : p.coords;
          const pts = partialPolyline(ll.map(scr), t);
          const w = p.width ?? 5;
          const color = p.color ?? s.accent;
          const lab = p.label;
          const labelT = lab?.at ?? 1;
          const [lx, ly] = pointAlong(ll.map(scr), labelT);
          return (
            <g key={p.id} opacity={op}>
              <path
                d={polyD(pts)}
                fill="none"
                stroke={color}
                strokeWidth={w}
                strokeDasharray={p.dash?.join(' ')}
                strokeLinecap="round"
                strokeLinejoin="round"
                filter={p.glow ? 'url(#glow)' : undefined}
              />
              {lab && t >= labelT ? (
                <text
                  x={lx + (lab.dx ?? 14)}
                  y={ly + (lab.dy ?? -12)}
                  fill={color}
                  fontSize={30}
                  fontWeight={700}
                  stroke={s.background}
                  strokeWidth={6}
                  paintOrder="stroke"
                  opacity={fadeIn(frame, [p.draw[0] + (p.draw[1] - p.draw[0]) * labelT, 1e9], 12)}
                >
                  {lab.text}
                </text>
              ) : null}
            </g>
          );
        })}

        {(props.counters ?? [])
          .filter((c) => c.kind === 'distance' && c.a && c.b)
          .map((c) => {
            const op = fadeIn(frame, c.show, 12);
            if (op <= 0) return null;
            const [ax, ay] = scr(c.a!);
            const [bx, by] = scr(c.b!);
            const t = progress(frame, c.count);
            const ex = ax + (bx - ax) * t;
            const ey = ay + (by - ay) * t;
            const full = haversineKm(c.a!, c.b!) * (c.unit === 'mi' ? 0.621371 : 1);
            const step = c.round ?? 10;
            const val = Math.round((full * t) / step) * step;
            return (
              <g key={c.id} opacity={op}>
                <line x1={ax} y1={ay} x2={ex} y2={ey} stroke={s.text} strokeWidth={3} strokeDasharray="10 8" />
                <circle cx={ax} cy={ay} r={7} fill={s.text} />
                {t > 0.98 ? <circle cx={bx} cy={by} r={7} fill={s.text} /> : null}
                <text
                  x={(ax + ex) / 2 + 22}
                  y={(ay + ey) / 2}
                  fill={s.text}
                  fontSize={44}
                  fontWeight={800}
                  stroke={s.background}
                  strokeWidth={8}
                  paintOrder="stroke"
                >
                  {`${t >= 1 ? '≈ ' : ''}${val.toLocaleString('en-US')} ${c.unit ?? 'km'}`}
                </text>
              </g>
            );
          })}

        {(props.movers ?? []).map((m) => {
          const t = progress(frame, m.move);
          const pts = m.path.map(scr);
          const [x, y] = pointAlong(pts, t);
          const [px, py] = pointAlong(pts, Math.max(0, t - 0.01));
          const ang = (Math.atan2(y - py, x - px) * 180) / Math.PI;
          const color = m.color ?? s.accent;
          // Hidden until 10 frames before it starts moving, then stays at its destination.
          const mop = Math.min(1, Math.max(0, (frame - (m.move[0] - 10)) / 10));
          if (mop <= 0) return null;
          return (
            <g key={m.id} opacity={mop}>
              {m.trail ? (
                <path d={polyD(partialPolyline(pts, t))} fill="none" stroke={color} strokeWidth={3} strokeDasharray="2 10" strokeLinecap="round" opacity={0.8} />
              ) : null}
              <g transform={`translate(${x},${y}) rotate(${ang})`}>
                {m.icon === 'ship' ? (
                  <path d="M-18,-9 L12,-9 L22,0 L12,9 L-18,9 Z" fill={color} stroke={s.background} strokeWidth={2} />
                ) : m.icon === 'train' ? (
                  <rect x={-20} y={-8} width={40} height={16} rx={5} fill={color} stroke={s.background} strokeWidth={2} />
                ) : (
                  <circle r={10} fill={color} stroke={s.background} strokeWidth={3} />
                )}
              </g>
              {m.label ? (
                <text x={x + 26} y={y - 18} fill={color} fontSize={28} fontWeight={700} stroke={s.background} strokeWidth={6} paintOrder="stroke">
                  {m.label}
                </text>
              ) : null}
            </g>
          );
        })}

        {(props.markers ?? []).map((m) => {
          const op = fadeIn(frame, m.show, 10);
          if (op <= 0) return null;
          const [x, y] = scr(m.at);
          const color = m.color ?? s.text;
          const pulse = m.kind === 'pulse' ? ((frame - m.show[0]) % 45) / 45 : 0;
          const side = m.side ?? 'right';
          const tx = side === 'left' ? x - 18 : side === 'right' ? x + 18 : x;
          const ty = side === 'top' ? y - 22 : side === 'bottom' ? y + 42 : y + 10;
          const anchor = side === 'left' ? 'end' : side === 'right' ? 'start' : 'middle';
          return (
            <g key={m.id} opacity={op}>
              {m.kind === 'pulse' ? <circle cx={x} cy={y} r={10 + pulse * 30} fill="none" stroke={color} strokeWidth={3} opacity={1 - pulse} /> : null}
              {m.kind === 'star' ? (
                <path transform={`translate(${x},${y}) scale(1.4)`} d="M0,-10 L3,-3 L10,-3 L4,2 L6,9 L0,5 L-6,9 L-4,2 L-10,-3 L-3,-3 Z" fill={color} />
              ) : (
                <circle cx={x} cy={y} r={8} fill={color} stroke={s.background} strokeWidth={3} />
              )}
              {m.label ? (
                <text x={tx} y={ty} textAnchor={anchor} fill={color} fontSize={30} fontWeight={600} stroke={s.background} strokeWidth={6} paintOrder="stroke">
                  {m.label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      {/* Corner number counters */}
      {(props.counters ?? [])
        .filter((c) => c.kind === 'number')
        .map((c) => {
          const op = fadeIn(frame, c.show, 12);
          if (op <= 0) return null;
          const t = c.linear
            ? Math.min(1, Math.max(0, (frame - c.count[0]) / (c.count[1] - c.count[0])))
            : progress(frame, c.count);
          const v = (c.from ?? 0) + ((c.to ?? 0) - (c.from ?? 0)) * t;
          const pos = c.pos ?? 'top-right';
          return (
            <div
              key={c.id}
              style={{
                position: 'absolute',
                [pos.includes('top') ? 'top' : 'bottom']: 70,
                [pos.includes('left') ? 'left' : 'right']: 80,
                opacity: op,
                textAlign: pos.includes('left') ? 'left' : 'right',
                textShadow: '0 2px 12px rgba(0,0,0,.6)',
              }}
            >
              {c.label ? <div style={{fontSize: 30, opacity: 0.8, letterSpacing: 1}}>{c.label}</div> : null}
              <div style={{fontSize: 88, fontWeight: 800, color: s.accent, lineHeight: 1}}>
                {c.prefix ?? ''}
                {v.toLocaleString('en-US', {useGrouping: c.grouping ?? true, maximumFractionDigits: c.decimals ?? 0, minimumFractionDigits: c.decimals ?? 0})}
                {c.suffix ?? ''}
              </div>
            </div>
          );
        })}

      {/* Captions: the story is told here (no voiceover) */}
      {(props.captions ?? []).map((c, i) => {
        const op = fadeIn(frame, c.show, 14);
        if (op <= 0) return null;
        const rise = (1 - Math.min(1, (frame - c.show[0]) / 14)) * 18;
        const size = {s: 34, m: 46, l: 62, xl: 92}[c.size ?? 'm'];
        const pos = c.pos ?? 'bottom';
        const box: React.CSSProperties =
          pos === 'center'
            ? {top: 0, bottom: 0, left: 0, right: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center'}
            : pos === 'top'
              ? {top: 80, left: 160, right: 160, textAlign: 'center'}
              : pos === 'lower-left'
                ? {bottom: 110, left: 90, maxWidth: 900}
                : {bottom: 100, left: 200, right: 200, textAlign: 'center'};
        const dim = c.dim ?? pos === 'center';
        return (
          <React.Fragment key={i}>
          {dim ? <AbsoluteFill style={{background: 'rgba(5,10,14,0.6)', opacity: op}} /> : null}
          <div style={{position: 'absolute', ...box, opacity: op, transform: `translateY(${rise}px)`}}>
            <div style={{fontSize: size, fontWeight: 800, lineHeight: 1.15, whiteSpace: 'pre-line', textShadow: '0 3px 18px rgba(0,0,0,.75)'}}>{c.text}</div>
            {c.sub ? <div style={{fontSize: size * 0.55, marginTop: 12, opacity: 0.85, whiteSpace: 'pre-line', textShadow: '0 2px 12px rgba(0,0,0,.75)'}}>{c.sub}</div> : null}
          </div>
          </React.Fragment>
        );
      })}

      {(props.sources ?? []).map((src, i) => {
        const op = fadeIn(frame, src.show, 10);
        if (op <= 0) return null;
        return (
          <div key={i} style={{position: 'absolute', right: 40, bottom: 30, fontSize: 20, opacity: op * 0.75, maxWidth: 900, textAlign: 'right'}}>
            Source: {src.text}
          </div>
        );
      })}
      <div style={{position: 'absolute', left: 40, bottom: 30, fontSize: 16, opacity: 0.45}}>Map data: Natural Earth</div>
    </AbsoluteFill>
  );
};
