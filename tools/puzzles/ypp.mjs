// YPP 5 PILLARS — automatic checks shared by the long-video gate (rules.mjs) and the Shorts gate
// (rules-short.mjs). Returns [{item, ok, detail, manual?}]. What can't be checked by a script is
// returned as a manual item, so it always shows up in the checklist.
//
//   1 ORIGINAL          no third-party media referenced by the episode/Short (we render it all)
//   2 NOT REPETITIVE    Shorts: hook/camera/reveal combo not identical to any of the last 5 Shorts
//   3 NO REUSED CONTENT Shorts come from our own episode; no puzzle is used by two Shorts anywhere
//   4 NOT MANIPULATIVE  no fake statistics, fake urgency or shock-only wording; every puzzle teaches
//   5 GUIDELINES        family-friendly words; honest titles (setup only, no answer, no hype)
import fs from 'node:fs';
import path from 'node:path';

const MEDIA = /\.(mp4|mov|webm|mkv|png|jpe?g|gif|webp|svg|mp3|wav|ogg|m4a|flac|aac)(\?|$)/i;
const URL = /^https?:\/\//i;

// every on-screen / published string of an episode or Short (sources excluded: they are citations)
const strings = (node, key = '', out = []) => {
  if (key === 'sources' || key === 'style' || key === 'shortStyle' || key === 'manual') return out; // citations + internal codes
  if (typeof node === 'string') out.push({key, text: node});
  else if (Array.isArray(node)) node.forEach((v) => strings(v, key, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) strings(v, k, out);
  return out;
};
const TEXT_KEYS = /^(title|question|lines|label|winner|why|realWorld|text|answer|comment|tease|score|end|shortsTitles|hook|intro|halfway)$/;

// fake statistics: "90% get this wrong", "only 1 in 10 people", "99% fail"
const FAKE_STAT = [/\b\d{1,3}\s?%\s*(of\s+)?(people|viewers|you|get|fail|can'?t|won'?t|will|are|miss)/i, /\b(only\s+)?\d+\s+in\s+\d+\s+(people|viewers)/i, /\b(most|nobody|no one|everyone)\s+(gets?|fails?|can'?t)\b/i];
// fake urgency / shock-only hype
const HYPE = /\b(watch before|before it'?s deleted|last chance|hurry|act now|you won'?t believe|shocking|insane|mind[- ]?blowing|gone wrong|banned|they don'?t want you|not clickbait|100% real)\b/i;
// family-friendly word list (kept short; add as needed)
const PROFANE = /\b(damn|hell|crap|shit|fuck|bitch|bastard|ass|wtf|stupid|idiot|kill(ed|s)?|blood|gun|bomb)\b/i;

export const yppChecks = (ep, epPath, {short = false} = {}) => {
  const out = [];
  const add = (item, ok, detail = '', manual = false) => out.push({item, ok: !!ok, detail, manual});
  const all = strings(ep);

  // 1 ORIGINAL — nothing is pulled in from outside: no media files or links outside `sources`
  const external = all.filter((s) => MEDIA.test(s.text) || (URL.test(s.text) && s.key !== 'url'));
  add('1 ORIGINAL: only our own simulations, music, SFX, puzzles (no third-party media)', !external.length, external.length ? external.map((s) => `${s.key}: ${s.text}`).join(', ') : 'all visuals simulated, music + SFX synthesized');

  // 4 NOT MANIPULATIVE + 5 GUIDELINES — wording of everything the viewer sees or reads
  const words = all.filter((s) => TEXT_KEYS.test(s.key));
  const stats = words.filter((s) => FAKE_STAT.some((re) => re.test(s.text)));
  const hype = words.filter((s) => HYPE.test(s.text));
  add('4 NOT MANIPULATIVE: no fake statistics', !stats.length, stats.map((s) => `"${s.text}"`).join(', ') || 'none');
  add('4 NOT MANIPULATIVE: no fake urgency / shock-only claims', !hype.length, hype.map((s) => `"${s.text}"`).join(', ') || 'none');
  const pzs = ep.puzzles ?? [];
  const teaches = pzs.every((p) => (p.why?.length || p.loop?.why) && (p.sources ?? []).some((x) => URL.test(x.url ?? '')));
  add('4 NOT MANIPULATIVE: every hook has an educational payoff (real "why" + cited source)', teaches, `${pzs.length} puzzle(s)`);
  const rude = words.filter((s) => PROFANE.test(s.text));
  add('5 GUIDELINES: family- and advertiser-friendly wording', !rude.length, rude.map((s) => `"${s.text}"`).join(', ') || 'clean');
  // a title must not give the answer away or promise more than happens
  const title = ep.title ?? pzs[0]?.loop?.title ?? '';
  const answers = pzs.flatMap((p) => [...(p.winner ?? []), p.loop?.answer].filter(Boolean)).map((w) => w.toUpperCase().replace(/[^A-Z0-9 ]/g, '').trim()).filter((w) => w.length > 3);
  // an answer phrase that is also part of the question (e.g. "...land in the cup?" / "IN THE CUP!") is not a leak
  const qText = pzs.flatMap((p) => [p.loop?.question, ...(Array.isArray(p.question) ? p.question : [p.question])]).filter(Boolean).join(' ').toUpperCase().replace(/[^A-Z0-9 ]/g, '');
  const leaky = title && answers.some((a) => title.toUpperCase().replace(/[^A-Z0-9 ]/g, '').includes(a) && !qText.includes(a));
  add('5 GUIDELINES: honest title (no answer, no hype)', !leaky && !HYPE.test(title) && !FAKE_STAT.some((re) => re.test(title)), title || '(title set at upload)');
  add('5 GUIDELINES: thumbnail shows only the set-up, only what really happens (checked by eye)', !!ep.manual?.thumbnailHonest, '', true);

  if (short) {
    const dir = path.dirname(path.resolve(epPath));
    const stories = path.resolve(dir, '..', '..'); // stories/
    const key = pzs[0]?.key;
    // 3 NO REUSED CONTENT — from our own episode, and no other Short anywhere uses this puzzle
    const parentOk = fs.existsSync(path.join(dir, '..', 'episode.json'));
    const others = [];
    for (const e of fs.readdirSync(stories)) {
      const sd = path.join(stories, e, 'shorts');
      if (!fs.existsSync(sd)) continue;
      for (const f of fs.readdirSync(sd)) {
        if (!f.endsWith('.json') || path.join(sd, f) === path.resolve(epPath)) continue;
        const o = JSON.parse(fs.readFileSync(path.join(sd, f), 'utf8'));
        if (o.puzzles?.[0]?.key === key) others.push(o.id);
      }
    }
    add('3 NO REUSED CONTENT: cut from our own episode, puzzle not in any other Short', parentOk && !others.length, others.length ? `also in ${others.join(', ')}` : `${key} unique`);
    // 2 NOT REPETITIVE — style combo vs the last 5 Shorts in memory/shorts-log.md
    const style = shortStyle(ep);
    const log = readShortsLog(path.resolve(stories, '..', 'memory', 'shorts-log.md'));
    const last5 = log.filter((r) => r.id !== ep.id).slice(-5);
    const same = last5.filter((r) => r.hook === style.hook && r.camera === style.camera && r.reveal === style.reveal);
    add('2 NOT REPETITIVE: hook + camera + reveal combo differs from the last 5 Shorts', !same.length, `${style.hook} · ${style.camera} · ${style.reveal}` + (same.length ? ` = ${same.map((r) => r.id).join(', ')}` : ''));
  } else {
    add('2 NOT REPETITIVE: theme, set, palette, camera, intro, hook vary (see Variety checks)', true, 'enforced by the Variety rules above');
    add('3 NO REUSED CONTENT: every puzzle new (see used-puzzles checks)', true, 'enforced by the Puzzles rules above');
  }
  return out;
};

// style of a Short, derived from how it is built (episode may override with shortStyle)
export const shortStyle = (ep) => {
  const z = ep.puzzles?.[0] ?? {};
  const f = z.frameShort ?? {};
  const lk = ep.look ?? {};
  const host = !!z.loop?.host;
  const hook = host ? 'host-at-lever-swoop' : ep.layout === 'loop' ? (lk.wide?.pullBack ? (lk.wide.pullBack[0] > 0.5 ? 'closeup-action-then-scale-reveal' : 'closeup-motion-pullback') : 'instant-motion-challenge') : 'motion-question-rewind';
  const camera = lk.shots ? 'host-dolly-side-profile' : lk.camera === 'cinematic' ? (lk.wide ? 'wide-push-orbit-cut' : 'cine-push-orbit-cut') : f.static !== undefined ? 'locked' : f.revealFocusAfter ? 'track-switch' : f.revealFocus || f.replayFocus ? 'track-multi' : 'track';
  const reveal = host && z.loop?.reveal?.some((w) => w.shot === 'face') ? 'fullspeed-facecut-sideangle-slowmo' : ep.layout === 'loop' ? (z.loop?.replay ? ((z.loop?.reveal?.[0]?.speed ?? 0) >= 0.95 ? 'freeze-pick-fullspeed-then-slowmo-replay' : 'freeze-pick-slowmo-replay') : 'freeze-pick-reveal-last') : ep.pacing === 'tight' ? 'slowmo-replay-shortwhy' : 'slowmo-replay-whycard';
  return {hook, camera, reveal, ...(ep.shortStyle ?? {})};
};

// | Short | Puzzle | Hook | Camera | Reveal | Status |
export const readShortsLog = (file) => {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => /^\|\s*ep\d/i.test(l))
    .map((l) => l.split('|').map((c) => c.trim()))
    .map((c) => ({id: c[1], puzzle: c[2], hook: c[3], camera: c[4], reveal: c[5], status: c[6]}));
};
