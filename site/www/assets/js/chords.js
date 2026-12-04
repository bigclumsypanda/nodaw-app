// Chord pads: the four degrees of section A, played in the key the visitor picks.

import { audio, onStopAll } from "./audio.js";
import { tine } from "./voices.js";

const NAMES = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const DEGREES = [
  { degree: "i7", root: 0, tones: [0, 3, 7, 10], suffix: "m7" },
  { degree: "iv7", root: 5, tones: [0, 3, 7, 10], suffix: "m7" },
  { degree: "bVII", root: 10, tones: [0, 4, 7], suffix: "" },
  { degree: "bIIImaj7", root: 3, tones: [0, 4, 7, 11], suffix: "maj7" },
];
const RING = 1.6;

let tonic = 2;
let voice = null;

export function setUpChords()
{
  const root = document.querySelector("[data-chords]");

  if (!root) {
    return;
  }

  const pads = [...root.querySelectorAll("[data-chord]")];
  const status = root.querySelector("[data-chord-status]");

  const rename = () => {
    for (const pad of pads) {
      const chord = DEGREES[Number(pad.dataset.chord)];
      const name = pad.querySelector("[data-chord-name]");

      if (name) {
        name.textContent = `${NAMES[(tonic + chord.root) % 12]}${chord.suffix}`;
      }
    }
  };

  for (const input of root.querySelectorAll('input[name="chord-key"]')) {
    input.addEventListener("change", () => {
      tonic = Number(input.value);
      rename();
    });
  }

  for (const pad of pads) {
    pad.addEventListener("click", () => {
      const chord = DEGREES[Number(pad.dataset.chord)];
      const notes = play(chord);

      if (!notes) {
        status.textContent = "This browser cannot play Web Audio.";
        return;
      }

      const name = `${NAMES[(tonic + chord.root) % 12]}${chord.suffix}`;
      status.textContent = `${chord.degree} is ${name}: ${notes.map((note) => NAMES[note % 12]).join(", ")}.`;
      pad.classList.add("is-struck");
      window.setTimeout(() => pad.classList.remove("is-struck"), 140);
    });
  }

  onStopAll(silence);
  rename();
}

function play(chord)
{
  const engine = audio();

  if (!engine) {
    return null;
  }

  silence();
  const { context, input } = engine;
  const output = context.createGain();
  output.gain.value = 0.9;
  output.connect(input);
  voice = output;

  const base = 48 + ((tonic + chord.root) % 12);
  const notes = chord.tones.map((tone) => base + tone);
  const time = context.currentTime + 0.02;

  notes.forEach((note, index) => {
    tine(context, output, time + index * 0.025, note, RING, 0.8);
  });

  window.setTimeout(() => {
    if (voice === output) {
      voice = null;
    }

    output.disconnect();
  }, (RING + 1.2) * 1000);

  return notes;
}

function silence()
{
  if (!voice) {
    return;
  }

  const output = voice;
  voice = null;
  const now = output.context.currentTime;
  output.gain.setTargetAtTime(0, now, 0.02);
  window.setTimeout(() => output.disconnect(), 150);
}
