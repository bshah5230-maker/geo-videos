// Make one Short (9:16, one puzzle, 30–50 s) per puzzle of a long episode.
//
//   node tools/puzzles/make-shorts.mjs <episode.json>
//
// Writes <episode dir>/shorts/<id>s<N>.json. Each Short re-uses the puzzle exactly as in the long
// video (same physics, same why + sources), tighter timing, no score chip, and ends on a
// cliffhanger: the NEXT puzzle's set-up (never its answer) with "next in the full video".
// The boss Short points back to the rest of the episode. All wording comes from the episode file.
import fs from 'node:fs';
import path from 'node:path';

const epPath = process.argv[2];
if (!epPath) {
  console.error('usage: node tools/puzzles/make-shorts.mjs <episode.json>');
  process.exit(1);
}
const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const out = path.join(path.dirname(epPath), 'shorts');
fs.mkdirSync(out, {recursive: true});
const N = ep.puzzles.length;
const actOf = (id) => {
  const idx = ep.puzzles.findIndex((p) => p.id === id);
  return [...(ep.acts ?? [])].reverse().find((a) => ep.puzzles.findIndex((p) => p.id === a.from) <= idx);
};
const words = (s) => s.trim().split(/\s+/).length;

ep.puzzles.forEach((pz, i) => {
  const n = i + 1;
  const last = n === N;
  const next = last ? ep.puzzles[0] : ep.puzzles[i + 1];
  const nextQ = next.question[next.question.length - 1];
  const lines = ep.shortsEnd?.[pz.id] ?? (last ? [`${N - 1} MORE IN THE FULL VIDEO`, `CAN YOU BEAT #1–#${N - 1}?`] : [`NEXT IN THE FULL VIDEO:`, nextQ]);
  if (lines.some((l) => words(l) > 8)) throw new Error(`${pz.id}: end line over 8 words`);
  const act = actOf(pz.id);
  const {realtime, ...p0} = pz; // Shorts skip the real-speed pass
  void realtime;
  // paramsShort: same physics, laid out / sized for a 9:16 close camera (verified like the original)
  const forShort = (z) => ({...z, params: {...z.params, ...(z.paramsShort ?? {})}, ...(z.revealShort ? {reveal: z.revealShort} : {}), ...(z.replayShort ? {replay: z.replayShort} : {}), ...(z.winnerShort ? {winner: z.winnerShort} : {})});
  const p = forShort(p0);
  const short = {
    id: `${ep.id}s${n}`,
    format: 'short',
    parent: ep.id,
    title: ep.shortsTitles?.[pz.id] ?? null,
    studio: ep.studio,
    acts: act ? [{...act, from: pz.id}] : [],
    choiceColors: ep.choiceColors,
    fps: ep.fps ?? 30,
    music: {...(ep.music ?? {}), seed: (ep.music?.seed ?? 1) * 100 + n},
    timing: {shortHook: 1.8, question: 2.2, question2: 1.4, setup: 0, choices: 3.6, pause: 3.7, winner: 2.6, whyLine: 2.8, whyIntro: 0.3, score: 2.2, endLine: 2.5, ...(ep.shortsTiming ?? {})},
    puzzles: [{...p, tag: last ? 'FINAL BOSS' : `PUZZLE ${n}/${N}`}],
    teaser: {...forShort(next), id: `${next.id}t`},
    end: {lines},
  };
  // tight pacing test (episode.shortsTight[puzzle id]): shorter text, faster beats, 15–22 s
  const tight = ep.shortsTight?.[pz.id];
  if (tight) {
    const z = short.puzzles[0];
    if (tight.question) z.question = tight.question;
    if (tight.why) z.why = tight.why;
    if (tight.realWorld) z.realWorld = tight.realWorld;
    if (tight.realWorld === null) delete z.realWorld; // all WHY time goes to the physics; real-world example goes in the description
    if (tight.winner) z.winner = tight.winner;
    if (tight.reveal) z.reveal = tight.reveal;
    if (tight.replay) z.replay = tight.replay;
    if (tight.end) short.end = {lines: tight.end};
    short.timing = {...short.timing, ...(tight.timing ?? {})};
    short.lengthRange = tight.lengthRange ?? [15, 22];
    short.pacing = 'tight';
  }
  // no "PUZZLE n/9" label on any Short (it reads as an intro; the hook must start instantly)
  delete short.puzzles[0].tag;
  // LOOP layout (episode.shortsLoop[puzzle id]): in motion from frame 0, centred challenge, freeze
  // before the result → pause and pick → reveal + physics line at the very end → loops
  const loop = ep.shortsLoop?.[pz.id];
  if (loop) {
    const z = short.puzzles[0];
    z.loop = loop;
    z.reveal = loop.reveal;
    // the Short may stage the SAME principle with its own set-up (e.g. the loop puzzle with a cart + rider)
    if (loop.sim) {
      z.sim = loop.sim;
      z.params = loop.params;
      delete z.paramsShort;
    }
    for (const k of ['choices', 'question', 'why']) if (loop[k] !== undefined) z[k] = loop[k];
    if (loop.answerKey) z.answer = loop.answerKey; // loop.answer is the winner TEXT, answerKey the correct choice
    if (loop.replay) z.replay = loop.replay; // sized + verified like any replay
    if (loop.frameShort) z.frameShort = {...(z.frameShort ?? {}), ...loop.frameShort};
    short.layout = 'loop';
    short.pacing = 'tight';
    short.lengthRange = loop.lengthRange ?? [15, 22];
    short.timing = {...short.timing, build: 4.4, pause: 3.75, winner: 3.4, ...(loop.timing ?? {})};
    delete short.teaser;
    short.end = {lines: []};
    if (loop.look) short.look = loop.look; // e.g. the architectural chamber + glowing trails
  }
  fs.writeFileSync(path.join(out, `${short.id}.json`), JSON.stringify(short, null, 1));
  console.log(`${short.id}: ${pz.id} → teaser ${next.id}`);
});
