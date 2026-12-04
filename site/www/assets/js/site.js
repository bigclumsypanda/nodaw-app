// Entry point. Nothing here makes sound until a visitor presses a play, chord or variant button.

import { setUpChords } from "./chords.js";
import { setUpDownloads } from "./downloads.js";
import { drawEffectCurve, drawToneChart, setUpCopyButtons, setUpScoreDemo } from "./page.js";
import { setUpSfx } from "./sfx.js";
import { setUpSketch } from "./sketch.js";

document.documentElement.classList.remove("no-js");

setUpDownloads();
setUpScoreDemo();
setUpSketch();
setUpChords();
setUpSfx();
setUpCopyButtons();
drawEffectCurve();
drawToneChart();
