# MapStory — the "maps that move" tool

One renderer for every map video. Each video is a **story JSON** (kept in the private
`video-stories` repo); this repo only holds the tool and a neutral demo.

```bash
node tools/mapdata.mjs examples/map-demo.json        # builds public/generated/map-demo.json
npx remotion studio                                   # preview the demo (composition MapDemo)
npx remotion render src/index.ts MapStory out/demo.mp4 --props=examples/map-demo.json
```

On GitHub: **Actions → Render story → Run workflow**, with the story's path in `video-stories`.

## What a story can contain (full list in `src/map/types.ts`)

| Key | What it does | Used for |
|-----|--------------|----------|
| `bbox` | Area of the world; the base map fits it at zoom 1 | every video |
| `camera` | Keyframes `{frame, center:[lon,lat], zoom}`; glides between them | every video |
| `rivers` | Natural Earth rivers to show, by name, with a visible window | rivers |
| `paths` | Lines that draw on (`draw`), fade (`fade`), dashed, smoothed, glowing, labelled | old/new river courses, trade routes, railways |
| `areas` | Outlines that morph between keyframes | shrinking lakes, growing coastlines, deltas |
| `markers` | Dots, pulses or stars with labels | cities, breach points, sites |
| `movers` | A ship, train or dot travelling a route, optional trail | caravans, ships, trains |
| `counters` | `distance` (live great-circle km/mi with a measuring line) or `number` (corner counter) | "400 km", "% of lake left", "days" |
| `captions` | On-screen story text (no voiceover) | every scene |
| `sources` | Source card bottom-right | every fact on screen |
| `music` | Audio file in `public/` | every video |

Notes
- Coordinates are `[longitude, latitude]`. Polygons can go either direction.
- Frames are absolute at the story's fps (default 30): 30 frames = 1 second.
- Base map: Natural Earth (public domain). Credit is shown on screen automatically.
- Historical lines (old rivers, routes) are drawn from waypoints in the story; label them "approximate".

## Full videos (several scenes)

A `video.json` manifest lists scenes in order (`map` = a MapStory JSON, `manim` = a Manim
Python file + scene name), a crossfade and optional music. Build it with:

```bash
node tools/build_video.mjs path/to/video.json out/video.mp4
```

The **Render story** workflow does the same when you give it a manifest path.
