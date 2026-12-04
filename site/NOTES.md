# Landing page notes

Only `site/www` is published, as is: no build step, no dependencies.

## Where it lives and why

- `site/` in `main`, beside the app: the page describes the code next to it, so a change to a feature and to its claim on the page can land in one commit. `docs/` holds the architecture pages.
- `.github/workflows/pages.yml` deploys `site/www` through GitHub Actions (`configure-pages`, `upload-pages-artifact`, `deploy-pages`). It runs only by hand (`workflow_dispatch`; the push trigger is commented out) and only in `bigclumsypanda/nodaw-app`. Pages must be set to "GitHub Actions" in the repository settings before the first run.
- Every URL in the page is relative, so it works under the `/nodaw-app/` base path and in the preview without a `<base>` element.

## Preview

`node site/preview.mjs` serves `site/www` at http://127.0.0.1:4318/nodaw-app/, the same base path GitHub Pages uses (`node site/preview.mjs 5000` for another port).
The page calls `https://api.github.com/repos/bigclumsypanda/nodaw-app/releases/latest` for the version, file names and sizes; without it every download link points at the Releases page.

## Rules the page keeps

- A strict CSP in a meta tag: scripts, styles, fonts and images from the site only; the one connection is GitHub's releases API. No inline scripts, styles or event handlers: scripts set CSS custom properties through `style.setProperty` and SVG attributes, which the CSP allows.
- No cookies, trackers, analytics, CDNs or remote fonts. The font is Geist from the app's own `@fontsource-variable/geist` dependency (latin subset), with its OFL license beside it. Code uses the system monospace font.
- No screenshots: the logo, the track rows, the knob, the EQ curve, the tonal chart, the score and the tool cards are rebuilt in HTML, CSS and SVG. The instrument glyphs are the app's own paths (`InstrumentGlyphs.ts`, `InstrumentKindGlyphs.ts`); the lo-fi tonal target is copied from `TonalTargetsData.ts`.
- Light and dark follow the system; there is no toggle. Tokens are the app's `index.css` values; the logo's violet is the one action color.

## Claims

- The score excerpt was run through NoDAW's own `ScoreParser`, `ExpansionEngine` and `RenderPlanCompiler` (a throwaway test, not kept): no diagnostics, both macros active, the chords expand to Dm7, Gm7, C and Fmaj7, and the bass notes match what `assets/js/sketch.js` plays. Change the excerpt and the sketch together, and check them again.
- Pack counts, providers, MCP clients, export formats, loudness targets and the mix profiles come from the app's English strings, `src-tauri/resources/content-index.json` and the code they name; the first-launch steps and support links are copied from `README.md`.

## Sound

- Nothing plays until a click on a play, chord or variant button. One AudioContext is created inside that click (`assets/js/audio.js`).
- Every voice goes through one bus: a gain of 0.5 and a `tanh` soft clipper that is unity for quiet input and never leaves ±0.5, so nothing can exceed −6 dBFS. `DynamicsCompressorNode` is not used because its automatic makeup gain raises quiet input.
- Measured in headless Chrome on the bus: the sketch peaks at about −7.5 dBFS (RMS about −21.5 dBFS over its 25 s); a chord peaks near −17 dBFS; the sound effects peak between −14 and −17 dBFS.
- The sketch stops by itself after 8 bars (about 25 s), on its Stop button, and whenever the page is hidden or left (`pagehide`, `visibilitychange`). Chords ring about 2 s, effects about a second.
- Reduced motion keeps the sound (it only plays on request) and drops the motion: no hero build-up, no scroll reveal, the logo stays still, the playhead jumps by bars and meters update ten times a second.
- Every sound has a visual equivalent: the pressed state of the button, a status line read by screen readers, meters, the playhead and the waveform.

## Taste calls

- The scroll reveal moves section headings only, by transform: content stays readable in any capture, and nothing overlaps the notes under the cards while it runs.
- The sound effect waveforms are offline renders (`OfflineAudioContext`) of the same recipe code the buttons play, drawn when the page is idle.
- The filter curves come from the Audio EQ Cookbook formulas that `BiquadFilterNode` uses, computed in JavaScript, so drawing them needs no AudioContext before a click.
