# geo-videos — video toolkit

A ready-to-use toolkit with **20 open-source animation and audio tools** installed together.
It renders videos **for free on GitHub Actions** (public repo + standard runner).
No video templates or channel niche yet; those get added on top of this.

## How to check everything works

1. Open the **Actions** tab of this repo.
2. Click **Toolkit check** → **Run workflow** → **Run workflow**.
3. Wait ~10–15 minutes. Open the finished run and download **toolkit-check** at the bottom.
   It contains a test video (Remotion + Three.js + GSAP + Lottie), a Manim animation,
   a beat analysis from librosa and a free music file from Openverse.
   Downloads are deleted automatically after 1 day.

## The 20 tools and where they live

| # | Tool | Type | Where in this repo |
|---|------|------|--------------------|
| 01 | motion-design-skill (LottieFiles) | Claude skill | `vendor-skills/`, linked in `.claude/skills/motion-design` |
| 02 | Motion AI Kit | Claude skills | `vendor-skills/`, linked as `animate`, `css-spring`, `transition-preview`, … |
| 03 | Remotion Skills | Claude skills | `vendor-skills/`, linked as `remotion-*` |
| 04 | Hairline | Claude skills | `vendor-skills/`, linked as `hairline-create`, `hairline-adopt` |
| 05 | /anatomy | Claude skill | `vendor-skills/`, linked as `anatomy` |
| 06 | anatomy-reveal | Claude skill | `vendor-skills/`, linked as `anatomy-reveal` |
| 07 | Scenario Blender skills | Claude skills | `vendor-skills/`, linked as `scenario-blender-*` |
| 08 | Three.js | JS library | `package.json` |
| 09 | react-three-rapier | JS library | `package.json` |
| 10 | react-postprocessing | JS library | `package.json` |
| 11 | three.quarks | JS library | `package.json` |
| 12 | Tweakpane | JS library (preview tweaking) | `package.json` (dev) |
| 13 | GSAP | JS library | `package.json` |
| 14 | Remotion | Video renderer | `package.json`, `src/` |
| 15 | Manim | Python | `requirements.txt`, test: `tools/manim_check.py` |
| 16 | Lottie | JS library | `package.json` (`lottie-web` + `@remotion/lottie`) |
| 17 | Openverse | Free media API | `tools/openverse.py` (nothing to install) |
| 18 | librosa | Python | `requirements.txt`, `tools/beats.py` |
| 19 | WhisperX | Python (optional, large) | `requirements-whisperx.txt`, `tools/transcribe.py` |
| 20 | FFmpeg | System tool | installed by the workflow (`apt-get`) |

## Good to know

- **Skills (01–07)** are instructions for Claude, not code that runs in a render.
  They are pulled in as git submodules (links to the original repos, not copies) and
  linked into `.claude/skills/`, so Claude Code picks them up when working in this repo.
- **Scenario Blender skills (07)** need Blender running on a computer with the Scenario
  extension (and a Scenario account for its paid generation features). They can't run on GitHub Actions.
- **Motion AI Kit (02)**: some of its tools may ask for a Motion account.
- **Physics (09) and particles (11)** run in real time by default. Inside Remotion they need
  to be stepped frame by frame so every render is identical; templates built on this repo should do that.
- **Remotion license**: free for individuals and companies of up to 3 people. Check
  remotion.dev/license if your team grows.
- **Openverse media**: keep the `.credit.txt` written next to each download and paste it
  into the video description.

## Run on a computer (optional)

```bash
git clone --recurse-submodules https://github.com/bshah5230-maker/geo-videos
cd geo-videos
npm ci
npx remotion studio        # live preview in the browser
npx remotion render src/index.ts ToolkitCheck out/check.mp4
```
