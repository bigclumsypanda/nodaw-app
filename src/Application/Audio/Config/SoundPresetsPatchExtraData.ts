import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";

import { LEVEL, macro, patchPreset } from "./SoundPresetsCommonData";

export const PATCH_EXTRA_PRESETS: readonly SoundPreset[] = [
  patchPreset("fx/noise-sweep", ["fx"], ["sweep", "noise", "riser", "tension", "transition"], "Band-passed noise sweep with a rising filter; builds tension into drops and scene changes.", [
    { kind: "noise", id: "noise1", level: 0.55 },
    { kind: "filter", id: "filter1", mode: "bandpass", cutoffHz: 1_000, resonance: 2.6 },
    { kind: "env", id: "rise", attackS: 3, decayS: 0.6, sustain: 1, releaseS: 0.8, target: "filterCutoff", amount: 3.2 },
    { kind: "env", id: "amp", attackS: 0.7, decayS: 0.5, sustain: 1, releaseS: 0.9, target: "amp", amount: 1 },
    { kind: "gain", id: "gain1", level: 0.85 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 200, 12_000, "exp", 0.4),
    character: macro("sound.resonance", 0.8, 6, "linear", 0.35),
    length: macro("sound.attack", 0.2, 8, "linear", 0.05),
    release: macro("sound.release", 0.1, 4, "linear", 0.2),
  }),
  patchPreset("fx/sub-drop", ["fx", "bass"], ["drop", "sub", "impact", "tension", "electronic"], "Descending sub drop with a short noise click; impacts, transitions and tension hits.", [
    { kind: "osc", id: "sub", waveform: "sine", level: 0.95, octave: -1, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "noise", id: "click", level: 0.3 },
    { kind: "filter", id: "filter1", mode: "lowpass", cutoffHz: 1_500, resonance: 1.3 },
    { kind: "env", id: "drop", attackS: 0.002, decayS: 1.4, sustain: 0, releaseS: 0.4, target: "pitch", amount: 12 },
    { kind: "env", id: "amp", attackS: 0.001, decayS: 1.6, sustain: 0, releaseS: 0.5, target: "amp", amount: 1 },
    { kind: "gain", id: "gain1", level: 0.9 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 300, 6_000, "exp", 0.5),
    character: macro("sound.resonance", 0.7, 4, "linear", 0.2),
    punch: macro("sound.attack", 0.001, 0.3, "linear", 0.05),
    decay: macro("sound.decay", 0.4, 3, "linear", 0.45),
    tail: macro("sound.release", 0.1, 1.5, "linear", 0.3),
  }),
  patchPreset("fx/tape-stop", ["fx"], ["tape", "stop", "pitch", "effect", "transition"], "Pitch-down tape stop effect with detuned saws; ends phrases and transitions.", [
    { kind: "osc", id: "osc1", waveform: "saw", level: 0.55, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "osc", id: "osc2", waveform: "saw", level: 0.4, octave: 0, semitone: 0, fineCents: 9, pulseWidth: 0.5 },
    { kind: "noise", id: "noise1", level: 0.06 },
    { kind: "filter", id: "filter1", mode: "lowpass", cutoffHz: 2_200, resonance: 2.0 },
    { kind: "env", id: "stop", attackS: 0.002, decayS: 1.5, sustain: 0, releaseS: 0.5, target: "pitch", amount: 12 },
    { kind: "env", id: "amp", attackS: 0.004, decayS: 1.5, sustain: 0.9, releaseS: 0.6, target: "amp", amount: 1 },
    { kind: "gain", id: "gain1", level: 0.8 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 400, 9_000, "exp", 0.55),
    character: macro("sound.resonance", 0.7, 5, "linear", 0.3),
    length: macro("sound.decay", 0.3, 3, "linear", 0.45),
    attack: macro("sound.attack", 0.001, 0.1, "linear", 0.05),
    release: macro("sound.release", 0.1, 2, "linear", 0.25),
  }),
  patchPreset("fx/vinyl-crackle", ["fx"], ["vinyl", "crackle", "hiss", "lofi", "texture"], "Vinyl crackle and hiss bed with slow amplitude drift; lo-fi intros and quiet sections.", [
    { kind: "noise", id: "hiss", level: 0.22 },
    { kind: "noise", id: "crackle", level: 0.12 },
    { kind: "filter", id: "filter1", mode: "highpass", cutoffHz: 2_500, resonance: 1.2 },
    { kind: "lfo", id: "trem", shape: "saw", rateHz: 9.5, target: "gainLevel", amount: 0.4 },
    { kind: "lfo", id: "trem2", shape: "triangle", rateHz: 13.7, target: "gainLevel", amount: 0.25 },
    { kind: "env", id: "amp", attackS: 0.05, decayS: 0.3, sustain: 1, releaseS: 0.5, target: "amp", amount: 1 },
    { kind: "gain", id: "gain1", level: 0.7 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 600, 14_000, "exp", 0.45),
    character: macro("sound.resonance", 0.6, 3.5, "linear", 0.2),
    attack: macro("sound.attack", 0.01, 1, "linear", 0.05),
    motion: macro("sound.motion", 0, 1, "linear", 0.4),
    release: macro("sound.release", 0.1, 2.5, "linear", 0.2),
  }),

  patchPreset("synth/pluck-stack", ["keys", "arp"], ["pluck", "layered", "synthetic", "short", "bright"], "Layered synthetic pluck with a snappy filter envelope; arpeggios, hooks and keys.", [
    { kind: "osc", id: "osc1", waveform: "triangle", level: 0.7, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "osc", id: "osc2", waveform: "sine", level: 0.35, octave: 1, semitone: 0, fineCents: 6, pulseWidth: 0.5 },
    { kind: "filter", id: "filter1", mode: "lowpass", cutoffHz: 1_900, resonance: 1.4 },
    { kind: "env", id: "fenv", attackS: 0.001, decayS: 0.22, sustain: 0, releaseS: 0.2, target: "filterCutoff", amount: 3 },
    { kind: "env", id: "amp", attackS: 0.001, decayS: 0.7, sustain: 0.35, releaseS: 0.3, target: "amp", amount: 1 },
    { kind: "gain", id: "gain1", level: 0.85 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 300, 12_000, "exp", 0.5),
    character: macro("sound.resonance", 0.7, 4, "linear", 0.2),
    attack: macro("sound.attack", 0.001, 0.05, "linear", 0.05),
    decay: macro("sound.decay", 0.05, 1.5, "linear", 0.25),
    release: macro("sound.release", 0.05, 1, "linear", 0.25),
  }),
  patchPreset("synth/organ-stack", ["keys", "pad"], ["organ", "additive", "stack", "keys", "sustained"], "Additive organ stack of octave sines under a soft lowpass; chords, hymns and pads.", [
    { kind: "osc", id: "osc1", waveform: "sine", level: 0.5, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "osc", id: "osc2", waveform: "sine", level: 0.32, octave: 1, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "osc", id: "osc3", waveform: "sine", level: 0.2, octave: 2, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "osc", id: "osc4", waveform: "sine", level: 0.3, octave: -1, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "filter", id: "filter1", mode: "lowpass", cutoffHz: 4_500, resonance: 1.1 },
    { kind: "env", id: "amp", attackS: 0.01, decayS: 0.2, sustain: 0.9, releaseS: 0.35, target: "amp", amount: 1 },
    { kind: "gain", id: "gain1", level: 0.75 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 800, 14_000, "exp", 0.6),
    character: macro("sound.resonance", 0.6, 3, "linear", 0.2),
    attack: macro("sound.attack", 0.005, 1, "linear", 0.05),
    decay: macro("sound.decay", 0.05, 1.2, "linear", 0.15),
    release: macro("sound.release", 0.1, 2, "linear", 0.15),
  }),
];
