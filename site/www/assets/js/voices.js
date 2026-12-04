// Small synthesized voices. Each starts at an exact AudioContext time and frees itself when done.
// Levels are linear peak gains before the bus; together they stay well under full scale.

import { noiseBuffer } from "./audio.js";

const FLOOR = 0.0001;

export function midiHz(note)
{
  return 440 * 2 ** ((note - 69) / 12);
}

function envelope(target, time, peak, attack, decay)
{
  const gain = target.createGain();
  gain.gain.setValueAtTime(FLOOR, time);
  gain.gain.exponentialRampToValueAtTime(peak, time + attack);
  gain.gain.exponentialRampToValueAtTime(FLOOR, time + attack + decay);

  return gain;
}

function release(nodes, at)
{
  const [first] = nodes;
  first.addEventListener("ended", () => {
    for (const node of nodes) {
      node.disconnect();
    }
  });
  first.stop(at);
}

export function kick(target, out, time, velocity)
{
  const osc = target.createOscillator();
  osc.frequency.setValueAtTime(140, time);
  osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);
  const amp = envelope(target, time, 0.85 * velocity, 0.004, 0.42);
  osc.connect(amp).connect(out);
  osc.start(time);
  release([osc, amp], time + 0.5);
}

export function snare(target, out, time, velocity)
{
  const body = target.createOscillator();
  body.type = "triangle";
  body.frequency.setValueAtTime(190, time);
  body.frequency.exponentialRampToValueAtTime(150, time + 0.08);
  const bodyAmp = envelope(target, time, 0.28 * velocity, 0.002, 0.1);
  body.connect(bodyAmp).connect(out);
  body.start(time);
  release([body, bodyAmp], time + 0.15);

  const source = target.createBufferSource();
  source.buffer = noiseBuffer(target);
  const band = target.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1900;
  band.Q.value = 0.7;
  const amp = envelope(target, time, 0.5 * velocity, 0.002, 0.2);
  source.connect(band).connect(amp).connect(out);
  source.start(time, Math.random() * 1.5);
  release([source, band, amp], time + 0.25);
}

export function hat(target, out, time, velocity)
{
  const source = target.createBufferSource();
  source.buffer = noiseBuffer(target);
  const high = target.createBiquadFilter();
  high.type = "highpass";
  high.frequency.value = 7000;
  const amp = envelope(target, time, 0.16 * velocity, 0.001, 0.05);
  source.connect(high).connect(amp).connect(out);
  source.start(time, Math.random() * 1.5);
  release([source, high, amp], time + 0.08);
}

export function bass(target, out, time, note, length, velocity)
{
  const hz = midiHz(note);
  const sine = target.createOscillator();
  sine.frequency.value = hz;
  const edge = target.createOscillator();
  edge.type = "triangle";
  edge.frequency.value = hz * 2;
  const edgeGain = target.createGain();
  edgeGain.gain.value = 0.12;
  const low = target.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 900;
  const amp = target.createGain();
  const peak = 0.5 * velocity;
  amp.gain.setValueAtTime(FLOOR, time);
  amp.gain.exponentialRampToValueAtTime(peak, time + 0.012);
  amp.gain.setTargetAtTime(peak * 0.7, time + 0.012, 0.2);
  amp.gain.setTargetAtTime(FLOOR, time + length, 0.04);
  sine.connect(low);
  edge.connect(edgeGain).connect(low);
  low.connect(amp).connect(out);
  sine.start(time);
  edge.start(time);
  edge.stop(time + length + 0.3);
  release([sine, edge, edgeGain, low, amp], time + length + 0.3);
}

/** A soft two-operator FM tine, the page's stand-in for an electric piano. */
export function tine(target, out, time, note, length, velocity)
{
  const hz = midiHz(note);
  const carrier = target.createOscillator();
  carrier.frequency.value = hz;
  const modulator = target.createOscillator();
  modulator.frequency.value = hz;
  const depth = target.createGain();
  depth.gain.setValueAtTime(hz * 1.4, time);
  depth.gain.exponentialRampToValueAtTime(hz * 0.15, time + 0.5);
  modulator.connect(depth).connect(carrier.frequency);

  const amp = target.createGain();
  const peak = 0.12 * velocity;
  amp.gain.setValueAtTime(FLOOR, time);
  amp.gain.exponentialRampToValueAtTime(peak, time + 0.006);
  amp.gain.setTargetAtTime(peak * 0.25, time + 0.006, 0.45);
  amp.gain.setTargetAtTime(FLOOR, time + length, 0.12);
  carrier.connect(amp).connect(out);

  const end = time + length + 0.8;
  carrier.start(time);
  modulator.start(time);
  modulator.stop(end);
  release([carrier, modulator, depth, amp], end);
}
