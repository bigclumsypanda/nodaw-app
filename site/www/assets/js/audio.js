// The page's one AudioContext, created and resumed inside the click that first asks for sound.
// Every voice goes through one bus: a fixed gain and a soft clipper (unity for quiet input) whose
// curve never leaves ±CEILING, so no demo can play above −6 dBFS whatever is stacked on it.

const BUS_GAIN = 0.5;
const CEILING = 0.5;

let context = null;
let bus = null;
const stoppers = new Set();

/** Returns the shared context and bus, or null where Web Audio is missing. Call from a user gesture. */
export function audio()
{
  if (!context) {
    const Context = window.AudioContext || window.webkitAudioContext;

    if (!Context) {
      return null;
    }

    context = new Context({ latencyHint: "interactive" });
    bus = createBus(context, context.destination);
  }

  if (context.state === "suspended") {
    context.resume().catch(() => {});
  }

  return { context, input: bus.input, analyser: bus.analyser };
}

/** The bus on any context; offline renders use it to measure what the page would play. */
export function createBus(target, destination)
{
  const input = target.createGain();
  input.gain.value = BUS_GAIN;

  // A waveshaper instead of DynamicsCompressorNode, whose automatic makeup gain lifts quiet input.
  const clipper = target.createWaveShaper();
  clipper.curve = softClipCurve();
  clipper.oversample = "2x";

  const analyser = target.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;

  input.connect(clipper);
  clipper.connect(analyser);
  clipper.connect(destination);

  return { input, analyser };
}

function softClipCurve()
{
  const curve = new Float32Array(2049);

  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = CEILING * Math.tanh(x / CEILING);
  }

  return curve;
}

/** A stop function every demo registers, so leaving or hiding the page silences everything. */
export function onStopAll(stop)
{
  stoppers.add(stop);

  return () => stoppers.delete(stop);
}

export function stopAll()
{
  for (const stop of [...stoppers]) {
    stop();
  }
}

window.addEventListener("pagehide", stopAll);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    stopAll();
  }
});

let noise = null;

/** Two seconds of seeded white noise, shared by every noise voice of a context. */
export function noiseBuffer(target)
{
  if (noise && noise.context === target) {
    return noise.buffer;
  }

  const buffer = target.createBuffer(1, Math.round(target.sampleRate * 2), target.sampleRate);
  const data = buffer.getChannelData(0);
  const random = seeded(7);

  for (let i = 0; i < data.length; i++) {
    data[i] = random() * 2 - 1;
  }

  noise = { context: target, buffer };

  return buffer;
}

/** Mulberry32: a small deterministic generator, so a seed always gives the same variant. */
export function seeded(seed)
{
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function prefersReducedMotion()
{
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
