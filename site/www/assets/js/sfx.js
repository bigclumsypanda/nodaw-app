// Sound effect cards: browser imitations of two built-in NoDAW recipes (sfx/coin, sfx/laser) and two
// score patches (zap, boom). A variant's seed picks its values inside the recipe's `vary` ranges, so
// variant 3 always sounds like variant 3, as NoDAW's seeded variants do.

import { audio, noiseBuffer, onStopAll, seeded } from "./audio.js";

const FLOOR = 0.0001;

function pick(random, [low, high])
{
  return low + (high - low) * random();
}

function envelope(target, time, peak, decay, tail)
{
  const gain = target.createGain();
  gain.gain.setValueAtTime(FLOOR, time);
  gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(peak * 0.05, time + decay);
  gain.gain.exponentialRampToValueAtTime(FLOOR, time + decay + tail);

  return gain;
}

function drive(target, amount)
{
  const shaper = target.createWaveShaper();
  const curve = new Float32Array(1025);
  const k = 1 + amount * 8;

  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }

  shaper.curve = curve;

  return shaper;
}

const RECIPES = {
  // zzfx blip freq=988 shape=1 jump=330 jumptime=0.08 | filter lp 6000 | vary frequency 950..1030, pitchJump 300..360, decay 0.55..0.65, cutoff 5200..6800
  coin(target, out, time, random)
  {
    const frequency = pick(random, [950, 1030]);
    const jump = pick(random, [300, 360]);
    const decay = pick(random, [0.55, 0.65]);
    const osc = target.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(frequency, time);
    osc.frequency.setValueAtTime(frequency + jump, time + 0.08);
    const low = target.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = pick(random, [5200, 6800]);
    low.Q.value = 0.8;
    const amp = envelope(target, time, 0.32, decay, 0.12);
    osc.connect(low).connect(amp).connect(out);
    osc.start(time);
    osc.stop(time + decay + 0.15);

    return decay + 0.15;
  },

  // two saws sweeping down (freq=1700 slide=-9, freq=850 slide=-4.5) | lp 5200 | drive | echo 0.1 s | vary frequency 1550..1850, decay 0.9..1, drive 0.5..0.7, echo mix 0.26..0.4
  laser(target, out, time, random)
  {
    const frequency = pick(random, [1550, 1850]);
    const decay = pick(random, [0.9, 1]);
    const slide = pick(random, [0.1, 0.16]);
    const low = target.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 5200;
    const shaper = drive(target, pick(random, [0.5, 0.7]));
    const amp = envelope(target, time, 0.3, decay * 0.55, decay * 0.45);
    low.connect(shaper).connect(amp).connect(out);

    for (const [ratio, level] of [[1, 1], [0.5, 0.7]]) {
      const osc = target.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(frequency * ratio, time);
      osc.frequency.exponentialRampToValueAtTime(frequency * ratio * slide, time + decay);
      const gain = target.createGain();
      gain.gain.value = level;
      osc.connect(gain).connect(low);
      osc.start(time);
      osc.stop(time + decay + 0.05);
    }

    const echo = target.createDelay(0.5);
    echo.delayTime.value = 0.1;
    const feedback = target.createGain();
    feedback.gain.value = 0.45;
    const wet = target.createGain();
    wet.gain.value = pick(random, [0.26, 0.4]);
    amp.connect(echo);
    echo.connect(feedback).connect(echo);
    echo.connect(wet).connect(out);

    return decay + 0.6;
  },

  // zzfx z freq=1400 shape=2 decay=0.6 slide=-8 dslide=-20 | lp 5000 | vary slide -10..-6
  zap(target, out, time, random)
  {
    const decay = 0.6;
    const end = 1400 * (0.04 + 0.06 * ((pick(random, [-10, -6]) + 10) / 4));
    const osc = target.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(1400, time);
    osc.frequency.exponentialRampToValueAtTime(end, time + decay);
    const low = target.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 5000;
    const amp = envelope(target, time, 0.32, decay, 0.15);
    osc.connect(low).connect(amp).connect(out);
    osc.start(time);
    osc.stop(time + decay + 0.2);

    return decay + 0.2;
  },

  // noise | lp 1200 with an envelope pulling the cutoff down | drive 0.5 mix 0.7 | room reverb mix 0.3
  boom(target, out, time, random)
  {
    const source = target.createBufferSource();
    source.buffer = noiseBuffer(target);
    const low = target.createBiquadFilter();
    low.type = "lowpass";
    low.Q.value = 1.2;
    const cutoff = pick(random, [1000, 1400]);
    low.frequency.setValueAtTime(cutoff, time);
    low.frequency.exponentialRampToValueAtTime(cutoff * 0.12, time + 0.4);
    const shaper = drive(target, 0.5);
    const amp = envelope(target, time, 0.45, 0.8, 0.5);
    source.connect(low).connect(shaper).connect(amp).connect(out);
    source.start(time, random() * 0.8);
    source.stop(time + 1.35);

    const room = target.createConvolver();
    room.buffer = roomImpulse(target);
    const wet = target.createGain();
    wet.gain.value = 0.3;
    amp.connect(room).connect(wet).connect(out);

    return 1.5;
  },
};

let impulse = null;

function roomImpulse(target)
{
  if (impulse && impulse.context === target) {
    return impulse.buffer;
  }

  const length = Math.round(target.sampleRate * 1.1);
  const buffer = target.createBuffer(2, length, target.sampleRate);
  const random = seeded(11);

  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);

    for (let i = 0; i < length; i++) {
      data[i] = (random() * 2 - 1) * Math.exp((-4.5 * i) / length) * 0.35;
    }
  }

  impulse = { context: target, buffer };

  return buffer;
}

/** Plays one variant into `out` from `time`; returns how long it sounds. */
export function playRecipe(id, variant, target, out, time)
{
  const recipe = RECIPES[id];

  return recipe ? recipe(target, out, time, seeded(variant * 7919 + id.length)) : 0;
}

let current = null;

export function setUpSfx()
{
  const root = document.querySelector("[data-sfx]");
  const status = document.querySelector("[data-sfx-status]");

  if (!root) {
    return;
  }

  for (const card of root.querySelectorAll("[data-sfx-id]")) {
    const id = card.dataset.sfxId;
    const name = card.querySelector("h3")?.textContent ?? id;

    for (const button of card.querySelectorAll("[data-variant]")) {
      button.addEventListener("click", () => {
        const variant = Number(button.dataset.variant);

        if (!play(id, variant, card)) {
          status.textContent = "This browser cannot play Web Audio.";
          return;
        }

        status.textContent = `Playing ${name}, variant ${variant}.`;
        button.classList.add("is-struck");
        window.setTimeout(() => button.classList.remove("is-struck"), 140);
        drawWave(card, id, variant);
      });
    }
  }

  onStopAll(silence);
  drawWhenIdle(root);
}

function play(id, variant, card)
{
  const engine = audio();

  if (!engine) {
    return false;
  }

  silence();
  const { context, input } = engine;
  const output = context.createGain();
  output.connect(input);
  const length = playRecipe(id, variant, context, output, context.currentTime + 0.02);
  const entry = { output, card };
  current = entry;
  card.classList.add("is-sounding");

  window.setTimeout(() => {
    card.classList.remove("is-sounding");
    output.disconnect();

    if (current === entry) {
      current = null;
    }
  }, (length + 0.8) * 1000);

  return true;
}

function silence()
{
  if (!current) {
    return;
  }

  const { output, card } = current;
  current = null;
  card.classList.remove("is-sounding");
  output.gain.setTargetAtTime(0, output.context.currentTime, 0.015);
  window.setTimeout(() => output.disconnect(), 120);
}

// Waveforms come from offline renders of the same recipes: no sound, no user gesture needed.

const WAVE_WIDTH = 240;
const WAVE_HEIGHT = 48;
const RENDER_RATE = 22050;
const cache = new Map();

async function render(id, variant)
{
  const key = `${id}:${variant}`;

  if (!cache.has(key)) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;

    if (!Offline) {
      return null;
    }

    const offline = new Offline(1, Math.round(RENDER_RATE * 1.6), RENDER_RATE);
    playRecipe(id, variant, offline, offline.destination, 0);
    cache.set(key, offline.startRendering().then((buffer) => buffer.getChannelData(0)));
  }

  return cache.get(key);
}

async function drawWave(card, id, variant)
{
  const path = card.querySelector("[data-sfx-wave]");
  const samples = path ? await render(id, variant).catch(() => null) : null;

  if (!samples) {
    return;
  }

  let max = 1e-6;

  for (const sample of samples) {
    max = Math.max(max, Math.abs(sample));
  }

  const columns = WAVE_WIDTH / 2;
  const size = Math.floor(samples.length / columns);
  const top = [];
  const bottom = [];

  for (let column = 0; column < columns; column++) {
    let peak = 0;

    for (let i = column * size; i < (column + 1) * size; i++) {
      peak = Math.max(peak, Math.abs(samples[i]));
    }

    const half = Math.max(0.6, (peak / max) * (WAVE_HEIGHT / 2 - 2));
    const x = (column * 2).toFixed(1);
    top.push(`${x} ${(WAVE_HEIGHT / 2 - half).toFixed(1)}`);
    bottom.unshift(`${x} ${(WAVE_HEIGHT / 2 + half).toFixed(1)}`);
  }

  path.setAttribute("d", `M${top.join(" L")} L${bottom.join(" L")} Z`);
}

/** Four short offline renders once the page is idle, so first paint never waits for them. */
function drawWhenIdle(root)
{
  const draw = () => {
    for (const card of root.querySelectorAll("[data-sfx-id]")) {
      drawWave(card, card.dataset.sfxId, 1);
    }
  };

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(draw, { timeout: 2000 });
  } else {
    window.setTimeout(draw, 500);
  }
}
