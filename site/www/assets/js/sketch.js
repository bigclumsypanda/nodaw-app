// The lo-fi sketch: section A of the score on the page (8 bars at 78 BPM, D dorian), scheduled on
// the audio clock, with live mute/solo/faders, a brightness macro, meters and the logo as a spectrum.

import { audio, onStopAll, prefersReducedMotion, seeded } from "./audio.js";
import { drawGrid, formatHz, responsePaths } from "./curves.js";
import { bass, hat, kick, snare, tine } from "./voices.js";

const TEMPO = 78;
const BEAT = 60 / TEMPO;
const STEP = BEAT / 2;
const SWING = 0.55;
const BARS = 8;
const STEPS_PER_BAR = 8;
const TOTAL_STEPS = BARS * STEPS_PER_BAR;
const LOOK_AHEAD = 0.12;
const TICK_MS = 25;
const TAIL = 1.2;

// chords A: i7 | iv7 | bVII | bIIImaj7, as semitones above the tonic.
const CHORDS = [[0, 3, 7, 10], [5, 8, 12, 15], [10, 14, 17], [3, 7, 10, 14]];
const TONIC = 50;

// drums A "k . . k s . . . | k . k . s . . k" hats="x*8"
const DRUMS = ["k..ks...", "k.k.s..k"];

// bass A line oct=-1 "c1 - . c1 . . c3 . | c1 - . . c2 . c3 ." as [step, chord tone, steps held]
const BASS = [[[0, 0, 2], [3, 0, 1], [6, 2, 1]], [[0, 0, 2], [4, 1, 1], [6, 2, 1]]];

// keys chord voicing=spread "1 . . 1 . . 1 ."
const KEY_HITS = [0, 3, 6];

const TRACKS = ["drums", "bass", "keys"];
const BASE_GAIN = { drums: 1, bass: 0.85, keys: 1 };

const MACRO = { min: 0.1, max: 0.9, value: 0.45 };
const CUTOFF_LOW = 300;
const CUTOFF_HIGH = 12000;
const KEYS_Q = 0.9;

const LOGO_REST = [219, 387, 555, 337, 471, 253];
const LOGO_CENTER = 511.5;
const LOGO_BANDS = [[50, 120], [120, 250], [250, 500], [500, 1200], [1200, 3000], [3000, 8000]];

const mixer = Object.fromEntries(TRACKS.map((name) => [name, { level: 0, mute: false, solo: false }]));
let run = null;
let frame = 0;

const ui = {
  toggles: [],
  labels: [],
  status: null,
  time: null,
  bar: null,
  lanes: null,
  meters: {},
  tracks: {},
  bands: [],
  springs: LOGO_REST.map(() => ({ value: 1, velocity: 0 })),
  peaks: {},
};

export function setUpSketch()
{
  ui.toggles = [...document.querySelectorAll("[data-sketch-toggle]")];
  ui.labels = [...document.querySelectorAll("[data-sketch-label]")];
  ui.status = document.querySelector("[data-sketch-status]");
  ui.time = document.querySelector("[data-sketch-time]");
  ui.bar = document.querySelector("[data-bar]");
  ui.lanes = document.querySelector("[data-lanes]");
  ui.bands = [...document.querySelectorAll("[data-band]")];

  for (const meter of document.querySelectorAll("[data-meter]")) {
    ui.meters[meter.dataset.meter] = meter;
  }

  for (const button of ui.toggles) {
    button.addEventListener("click", () => (run ? stop("Stopped.") : start()));
  }

  setUpTracks();
  setUpMacro();
  drawRuler();
  drawClips();
  onStopAll(() => run && stop("Stopped."));
}

function setUpTracks()
{
  for (const row of document.querySelectorAll("[data-track]")) {
    const name = row.dataset.track;
    const state = mixer[name];
    ui.tracks[name] = row;

    const mute = row.querySelector("[data-mute]");
    const solo = row.querySelector("[data-solo]");
    const level = row.querySelector("[data-level]");
    const out = row.querySelector("[data-level-out]");

    mute.addEventListener("click", () => {
      state.mute = !state.mute;
      mute.setAttribute("aria-pressed", String(state.mute));
      applyMix();
    });

    solo.addEventListener("click", () => {
      state.solo = !state.solo;
      solo.setAttribute("aria-pressed", String(state.solo));
      applyMix();
    });

    level.addEventListener("input", () => {
      state.level = Number(level.value);
      out.textContent = formatDb(state.level);
      level.setAttribute("aria-valuetext", formatDb(state.level));
      applyMix();
    });

    level.addEventListener("dblclick", () => {
      level.value = "0";
      level.dispatchEvent(new Event("input"));
    });
  }
}

function formatDb(db)
{
  return `${db > 0 ? "+" : db < 0 ? "−" : ""}${Math.abs(db).toFixed(1).replace(/\.0$/, "")} dB`;
}

function audibleGain(name)
{
  const anySolo = TRACKS.some((track) => mixer[track].solo);
  const state = mixer[name];
  const silent = state.mute || (anySolo && !state.solo);

  return silent ? 0 : BASE_GAIN[name] * 10 ** (state.level / 20);
}

function applyMix()
{
  for (const name of TRACKS) {
    const gain = audibleGain(name);
    ui.tracks[name]?.classList.toggle("is-silent", gain === 0);

    if (run) {
      run.gains[name].gain.setTargetAtTime(gain, run.context.currentTime, 0.015);
    }
  }
}

function cutoff()
{
  const t = (MACRO.value - MACRO.min) / (MACRO.max - MACRO.min);

  return CUTOFF_LOW * (CUTOFF_HIGH / CUTOFF_LOW) ** t;
}

function stepTime(origin, step)
{
  return origin + step * STEP + (step % 2 === 1 ? (SWING - 0.5) * BEAT : 0);
}

function start()
{
  const engine = audio();

  if (!engine) {
    announce("This browser cannot play Web Audio.");
    return;
  }

  const { context, input } = engine;
  const output = context.createGain();
  output.connect(input);

  const gains = {};
  const analysers = {};
  const inputs = {};

  for (const name of TRACKS) {
    gains[name] = context.createGain();
    gains[name].gain.value = audibleGain(name);
    analysers[name] = context.createAnalyser();
    analysers[name].fftSize = 1024;
    gains[name].connect(analysers[name]);
    gains[name].connect(output);
    inputs[name] = gains[name];
  }

  const filter = context.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = KEYS_Q;
  filter.frequency.value = cutoff();
  filter.connect(gains.keys);
  inputs.keys = filter;

  const origin = context.currentTime + 0.08;

  run = {
    context,
    engine,
    output,
    gains,
    analysers,
    inputs,
    filter,
    origin,
    next: 0,
    random: seeded(21),
    end: stepTime(origin, TOTAL_STEPS),
    timer: 0,
    lastBar: 0,
  };

  run.timer = window.setInterval(schedule, TICK_MS);
  schedule();
  setPlaying(true);
  announce(`Playing the sketch: section A, ${BARS} bars at ${TEMPO} BPM.`);
  loop();
}

function schedule()
{
  if (!run) {
    return;
  }

  const { context } = run;

  if (context.currentTime > run.end + TAIL) {
    stop("The sketch has ended.");
    return;
  }

  while (run.next < TOTAL_STEPS && stepTime(run.origin, run.next) < context.currentTime + LOOK_AHEAD) {
    playStep(run.next, stepTime(run.origin, run.next));
    run.next += 1;
  }
}

function humanize(amount)
{
  return 1 + (run.random() * 2 - 1) * amount;
}

function playStep(step, time)
{
  const bar = Math.floor(step / STEPS_PER_BAR);
  const inBar = step % STEPS_PER_BAR;
  const chord = CHORDS[bar % CHORDS.length];
  const { context, inputs } = run;

  const drum = DRUMS[bar % 2][inBar];

  if (drum === "k") {
    kick(context, inputs.drums, time, humanize(0.06));
  } else if (drum === "s") {
    snare(context, inputs.drums, time, 0.9 * humanize(0.08));
  }

  hat(context, inputs.drums, time, (inBar % 2 === 0 ? 0.75 : 0.45) * humanize(0.15));

  for (const [at, tone, held] of BASS[bar % 2]) {
    if (at === inBar) {
      const root = TONIC - 12 + chord[0] - (chord[0] >= 7 ? 12 : 0);
      const note = root + (chord[tone] - chord[0]);
      bass(context, inputs.bass, time, note, held * STEP * 0.92, 0.85 * humanize(0.08));
    }
  }

  if (KEY_HITS.includes(inBar)) {
    for (const note of voicing(chord)) {
      tine(context, inputs.keys, time, note, STEP * 1.5, 0.75 * humanize(0.12));
    }
  }
}

/** voicing=spread: root and fifth low, the third and seventh (or the octave) above. */
function voicing(chord)
{
  const root = TONIC + chord[0] - (chord[0] >= 7 ? 12 : 0);
  const fifth = root + (chord[2] - chord[0]);
  const third = root + (chord[1] - chord[0]) + 12;
  const top = chord.length > 3 ? root + (chord[3] - chord[0]) + 12 : root + 24;

  return [root, fifth, third, top];
}

function stop(message)
{
  if (!run) {
    return;
  }

  const ending = run;
  run = null;
  window.clearInterval(ending.timer);
  const now = ending.context.currentTime;
  ending.output.gain.cancelScheduledValues(now);
  ending.output.gain.setValueAtTime(ending.output.gain.value, now);
  ending.output.gain.setTargetAtTime(0, now, 0.02);
  window.setTimeout(() => ending.output.disconnect(), 200);

  setPlaying(false);
  announce(message);
}

function setPlaying(playing)
{
  document.documentElement.classList.toggle("is-playing", playing);

  for (const button of ui.toggles) {
    button.toggleAttribute("data-playing", playing);
  }

  for (const label of ui.labels) {
    label.textContent = playing ? "Stop" : "Play the sketch";
  }

  if (!playing && ui.time) {
    ui.time.textContent = `${BARS} bars · ${Math.round(TOTAL_STEPS * STEP)} s`;
  }
}

function announce(message)
{
  if (ui.status) {
    ui.status.textContent = message;
  }
}

// Display: one requestAnimationFrame loop while sound or settling motion remains.

const scratch = new Float32Array(2048);
let lastDraw = 0;

function loop()
{
  window.cancelAnimationFrame(frame);
  frame = window.requestAnimationFrame(draw);
}

function draw(now)
{
  const reduced = prefersReducedMotion();
  const busy = Boolean(run);

  if (reduced && now - lastDraw < 100 && busy) {
    frame = window.requestAnimationFrame(draw);
    return;
  }

  const dt = Math.min(0.05, (now - (lastDraw || now)) / 1000);
  lastDraw = now;
  let settling = false;

  if (busy) {
    const elapsed = Math.max(0, run.context.currentTime - run.origin);
    const total = run.end - run.origin;
    const bar = Math.min(BARS, Math.floor(elapsed / (STEPS_PER_BAR * STEP)) + 1);
    const position = reduced ? (bar - 1) / BARS : Math.min(1, elapsed / total);
    ui.lanes?.style.setProperty("--pos", position.toFixed(4));

    if (bar !== run.lastBar) {
      run.lastBar = bar;

      if (ui.bar) {
        ui.bar.textContent = String(bar);
      }

      if (ui.time) {
        ui.time.textContent = `Bar ${bar} of ${BARS}`;
      }
    }

    for (const name of TRACKS) {
      settling = setMeter(name, run.analysers[name]) || settling;
    }

    settling = setMeter("master", run.engine.analyser) || settling;
  } else {
    for (const name of [...TRACKS, "master"]) {
      settling = setMeter(name, null) || settling;
    }
  }

  if (!reduced) {
    settling = drawLogo(busy ? run.engine.analyser : null, dt) || settling;
  }

  if (busy || settling) {
    frame = window.requestAnimationFrame(draw);
  } else {
    lastDraw = 0;
    ui.lanes?.style.setProperty("--pos", "0");

    if (ui.bar) {
      ui.bar.textContent = "1";
    }
  }
}

function setMeter(name, analyser)
{
  const meter = ui.meters[name];

  if (!meter) {
    return false;
  }

  let level = 0;
  let peak = 0;

  if (analyser) {
    const samples = scratch.subarray(0, analyser.fftSize);
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    let max = 0;

    for (const sample of samples) {
      sum += sample * sample;
      max = Math.max(max, Math.abs(sample));
    }

    level = scale(20 * Math.log10(Math.sqrt(sum / samples.length) || 1e-9));
    peak = scale(20 * Math.log10(max || 1e-9));
  }

  const held = Math.max(peak, (ui.peaks[name] ?? 0) - 0.008);
  ui.peaks[name] = held;
  meter.style.setProperty("--level", level.toFixed(3));
  meter.style.setProperty("--peak", held.toFixed(3));

  return held > 0.001;
}

/** −48 dBFS to 0 dBFS across the meter; the bus ceiling sits at −6 dBFS, just under the red zone. */
function scale(db)
{
  return Math.min(1, Math.max(0, (db + 48) / 48));
}

const bins = new Float32Array(1024);

function drawLogo(analyser, dt)
{
  if (ui.bands.length === 0) {
    return false;
  }

  let levels = null;

  if (analyser) {
    analyser.getFloatFrequencyData(bins.subarray(0, analyser.frequencyBinCount));
    const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
    levels = LOGO_BANDS.map(([low, high]) => {
      let power = 0;
      let count = 0;

      for (let bin = Math.max(1, Math.floor(low / hzPerBin)); bin <= Math.ceil(high / hzPerBin); bin++) {
        power += 10 ** (bins[bin] / 10);
        count += 1;
      }

      const db = 10 * Math.log10(power / Math.max(count, 1) || 1e-12);

      return Math.min(1, Math.max(0, (db + 75) / 50));
    });
  }

  let moving = false;
  const steps = Math.max(1, Math.ceil(dt * 120));
  const h = dt / steps;

  ui.springs.forEach((spring, index) => {
    const target = levels ? 0.35 + 1.05 * levels[index] : 1;

    // Damped spring (ratio about 0.55): follows the level with weight instead of jittering.
    for (let i = 0; i < steps; i++) {
      const stiffness = 260;
      const damping = 2 * 0.55 * Math.sqrt(stiffness);
      const acceleration = stiffness * (target - spring.value) - damping * spring.velocity;
      spring.velocity += acceleration * h;
      spring.value += spring.velocity * h;
    }

    if (Math.abs(target - spring.value) > 0.002 || Math.abs(spring.velocity) > 0.002) {
      moving = true;
    }

    const height = Math.min(660, Math.max(64, LOGO_REST[index] * spring.value));
    const bar = ui.bands[index];
    bar.setAttribute("height", height.toFixed(1));
    bar.setAttribute("y", (LOGO_CENTER - height / 2).toFixed(1));
  });

  return moving;
}

// The macro knob and the filter curve it moves.

function setUpMacro()
{
  const knob = document.querySelector("[data-knob]");

  if (!knob) {
    return;
  }

  const arc = knob.querySelector("[data-knob-arc]");
  const cap = knob.querySelector("[data-knob-cap]");
  const out = document.querySelector("[data-knob-out]");
  const hzLabel = document.querySelector("[data-eq-hz]");
  const curve = document.querySelector("[data-eq-curve]");
  const fill = document.querySelector("[data-eq-fill]");
  const grid = document.querySelector("[data-eq-grid]");
  const plot = { width: 320, height: 120, topDb: 12, bottomDb: -36 };
  arc?.setAttribute("pathLength", "100");

  if (grid) {
    drawGrid(grid, plot, document.querySelector("[data-eq-axis]"));
  }

  const render = () => {
    const t = (MACRO.value - MACRO.min) / (MACRO.max - MACRO.min);
    const hz = cutoff();
    const text = MACRO.value.toFixed(2);
    knob.setAttribute("aria-valuenow", text);
    knob.setAttribute("aria-valuetext", `${text}, low-pass at ${formatHz(hz)}`);
    arc?.setAttribute("stroke-dasharray", `${(t * 100).toFixed(1)} 100`);
    cap?.setAttribute("transform", `rotate(${(-135 + t * 270).toFixed(1)} 32 32)`);

    if (out) {
      out.textContent = text;
    }

    if (hzLabel) {
      hzLabel.textContent = formatHz(hz);
    }

    if (curve && fill) {
      const paths = responsePaths([{ type: "lowpass", frequency: hz, q: KEYS_Q }], plot);
      curve.setAttribute("d", paths.curve);
      fill.setAttribute("d", paths.fill);
    }

    if (run) {
      run.filter.frequency.setTargetAtTime(hz, run.context.currentTime, 0.03);
    }
  };

  const set = (value) => {
    MACRO.value = Math.min(MACRO.max, Math.max(MACRO.min, value));
    render();
  };

  knob.addEventListener("keydown", (event) => {
    const steps = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1 };

    if (event.key in steps) {
      set(MACRO.value + steps[event.key]);
    } else if (event.key === "Home") {
      set(MACRO.min);
    } else if (event.key === "End") {
      set(MACRO.max);
    } else {
      return;
    }

    event.preventDefault();
  });

  // Dragging up turns it up: 180 px for the whole range, a tenth as fast with Shift.
  let drag = null;

  knob.addEventListener("pointerdown", (event) => {
    knob.setPointerCapture(event.pointerId);
    knob.setAttribute("data-dragging", "");
    drag = { y: event.clientY };
    knob.focus();
  });

  knob.addEventListener("pointermove", (event) => {
    if (!drag) {
      return;
    }

    const travel = (drag.y - event.clientY) / 180;
    drag.y = event.clientY;
    set(MACRO.value + travel * (event.shiftKey ? 0.1 : 1) * (MACRO.max - MACRO.min));
  });

  const end = () => {
    drag = null;
    knob.removeAttribute("data-dragging");
  };

  knob.addEventListener("pointerup", end);
  knob.addEventListener("pointercancel", end);

  render();
}

// The clips on the board, drawn from the same pattern data the scheduler plays.

const SVG = "http://www.w3.org/2000/svg";
const BAR_WIDTH = 80;
const CLIP_HEIGHT = 48;

function drawRuler()
{
  const ruler = document.querySelector("[data-ruler]");

  if (!ruler) {
    return;
  }

  ruler.replaceChildren(...Array.from({ length: BARS }, (_, index) => {
    const span = document.createElement("span");
    span.textContent = String(index + 1);

    return span;
  }));
}

function rect(x, y, width, height, opacity = 1)
{
  const node = document.createElementNS(SVG, "rect");
  node.setAttribute("x", x.toFixed(2));
  node.setAttribute("y", y.toFixed(2));
  node.setAttribute("width", width.toFixed(2));
  node.setAttribute("height", height.toFixed(2));
  node.setAttribute("rx", "1");

  if (opacity < 1) {
    node.setAttribute("opacity", String(opacity));
  }

  return node;
}

function gridLines()
{
  const lines = [];

  for (let bar = 1; bar < BARS; bar++) {
    const line = document.createElementNS(SVG, "line");
    line.setAttribute("class", "beat");
    line.setAttribute("x1", String(bar * BAR_WIDTH));
    line.setAttribute("x2", String(bar * BAR_WIDTH));
    line.setAttribute("y1", "0");
    line.setAttribute("y2", String(CLIP_HEIGHT));
    lines.push(line);
  }

  return lines;
}

function drawClips()
{
  const step = BAR_WIDTH / STEPS_PER_BAR;
  const clips = {};

  for (const svg of document.querySelectorAll("[data-clip]")) {
    svg.setAttribute("viewBox", `0 0 ${BARS * BAR_WIDTH} ${CLIP_HEIGHT}`);
    clips[svg.dataset.clip] = svg;
  }

  const drums = [];
  const bassNotes = [];
  const keys = [];

  for (let bar = 0; bar < BARS; bar++) {
    const x0 = bar * BAR_WIDTH;
    const chord = CHORDS[bar % CHORDS.length];

    for (let i = 0; i < STEPS_PER_BAR; i++) {
      const x = x0 + i * step + 1;
      const hit = DRUMS[bar % 2][i];
      drums.push(rect(x, 4, step - 2, 5, i % 2 === 0 ? 0.75 : 0.45));

      if (hit === "k") {
        drums.push(rect(x, 34, step - 2, 10));
      } else if (hit === "s") {
        drums.push(rect(x, 20, step - 2, 10, 0.85));
      }
    }

    for (const [at, tone, held] of BASS[bar % 2]) {
      const height = 40 - (chord[tone] - chord[0]) * 3.2;
      bassNotes.push(rect(x0 + at * step + 1, height, held * step - 2, 5));
    }

    for (const at of KEY_HITS) {
      voicing(chord).forEach((note) => {
        const y = 44 - (note - 40) * 1.05;
        keys.push(rect(x0 + at * step + 1, y, step * 1.5 - 2, 3, 0.9));
      });
    }
  }

  clips.drums?.replaceChildren(...gridLines(), ...drums);
  clips.bass?.replaceChildren(...gridLines(), ...bassNotes);
  clips.keys?.replaceChildren(...gridLines(), ...keys);
}
