const fs = require('fs');

const data = JSON.parse(fs.readFileSync('./video-data.json', 'utf8'));
const scenes = data.scenes || [];

// Rule 1: Must have at least 25 scenes (~6–10 minutes) for substantive long-form depth
if (scenes.length < 25) {
  throw new Error(`YPP Check Failed: Only ${scenes.length} scenes. Need at least 25 scenes for long-form depth.`);
}

// Rule 2: Prevent repetitive layouts (no layout can repeat back-to-back more than twice)
let streak = 1;
const usedLayouts = new Set();
for (let i = 0; i < scenes.length; i++) {
  usedLayouts.add(scenes[i].layout);
  if (i > 0 && scenes[i].layout === scenes[i - 1].layout) {
    streak++;
    if (streak > 2) {
      throw new Error(`YPP Check Failed: Layout "${scenes[i].layout}" repeated 3+ times in a row at scene ${i + 1}.`);
    }
  } else {
    streak = 1;
  }
}

// Rule 3: Must use all 4 visual formats (intro, compare, chart, fact)
if (usedLayouts.size < 4) {
  throw new Error(`YPP Check Failed: Only used ${usedLayouts.size} visual layouts. Must use all 4 layouts.`);
}

// Rule 4: Prevent duplicate titles or lazy filler text
const titles = new Set();
scenes.forEach((s, idx) => {
  if (!s.title || s.title.length < 10) {
    throw new Error(`YPP Check Failed: Scene ${idx + 1} title is too short or empty.`);
  }
  if (titles.has(s.title.toLowerCase())) {
    throw new Error(`YPP Check Failed: Duplicate scene title "${s.title}" found.`);
  }
  titles.add(s.title.toLowerCase());
});

console.log('✅ YPP Quality & Visual Variety Check Passed!');

