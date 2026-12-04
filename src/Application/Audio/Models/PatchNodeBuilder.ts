import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { PATCH_FILTER_MODES, PATCH_LFO_SHAPES, PATCH_NODE_KINDS, PATCH_WAVEFORMS } from "../Config/PatchRecipeVocabulary";
import { SampleNodeBuilder } from "./SampleNodeBuilder";
import { ZzfxNodeBuilder } from "./ZzfxNodeBuilder";

export class PatchNodeBuilder
{
  static build(
    kind: string,
    id: string,
    modeWord: string | null,
    args: Map<string, string>,
    target: { name: import("@/Application/Audio/Types/ModTarget").ModTarget; amount: number } | null,
  ): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    const allowed: Readonly<Record<string, readonly string[]>> = {
      osc: ["level", "oct", "octave", "semi", "semitone", "fine", "finecents", "pw", "pulsewidth", "wave", "waveform"],
      noise: ["level"],
      zzfx: ZzfxNodeBuilder.ALIASES,
      sample: SampleNodeBuilder.ALIASES,
      filter: ["cutoff", "cutoffhz", "res", "resonance", "mode"],
      gain: ["level"],
      delay: ["frames", "mix", "feedback"],
      mix: ["with", "level"],
      distortion: ["drive", "tone", "mix"],
      chorus: ["rate", "ratehz", "depth", "mix"],
      reverb: ["room", "damp", "mix"],
      env: ["a", "attack", "d", "decay", "s", "sustain", "r", "release"],
      lfo: ["rate", "ratehz", "amount", "shape"],
    };

    if (!(kind in allowed)) {
      return { ok: false, error: `unknown patch node kind \`${kind}\` (expected ${PATCH_NODE_KINDS.join(", ")})` };
    }

    for (const key of args.keys()) {
      if (!allowed[kind]!.includes(key)) {
        return { ok: false, error: `patch \`${id}\`: unknown ${kind} parameter \`${key}\` (allowed: ${allowed[kind]!.join(", ")})` };
      }
    }

    if (kind === "osc") {
      return PatchNodeBuilder.osc(id, modeWord, args);
    }

    if (kind === "noise") {
      const level = PatchNodeBuilder.number(id, args, ["level"], 0.3);

      return typeof level === "string" ? { ok: false, error: level } : { ok: true, nodes: [{ kind: "noise", id, level }] };
    }

    if (kind === "zzfx") {
      return ZzfxNodeBuilder.build(id, args);
    }

    if (kind === "sample") {
      return SampleNodeBuilder.build(id, args);
    }

    if (kind === "filter") {
      return PatchNodeBuilder.filter(id, modeWord, args);
    }

    if (kind === "gain") {
      const level = PatchNodeBuilder.number(id, args, ["level"], 0.8);

      return typeof level === "string" ? { ok: false, error: level } : { ok: true, nodes: [{ kind: "gain", id, level }] };
    }

    if (kind === "delay") {
      const frames = PatchNodeBuilder.number(id, args, ["frames"], 12_000);
      const mix = PatchNodeBuilder.number(id, args, ["mix"], 0.25);
      const feedback = PatchNodeBuilder.number(id, args, ["feedback"], 0.3);

      for (const value of [frames, mix, feedback]) {
        if (typeof value === "string") {
          return { ok: false, error: value };
        }
      }

      return {
        ok: true,
        nodes: [{ kind: "delay", id, frames: Math.max(0, Math.round(frames as number)), mix: mix as number, feedback: feedback as number }],
      };
    }

    if (kind === "mix") {
      const source = args.get("with");

      if (source === undefined) {
        return { ok: false, error: `patch \`${id}\`: mix needs with=<source id>` };
      }

      const level = PatchNodeBuilder.number(id, args, ["level"], 0.5);

      return typeof level === "string" ? { ok: false, error: level } : { ok: true, nodes: [{ kind: "mix", id, source, level }] };
    }

    if (kind === "distortion") {
      const drive = PatchNodeBuilder.number(id, args, ["drive"], 0.5);
      const tone = PatchNodeBuilder.number(id, args, ["tone"], 0.5);
      const mix = PatchNodeBuilder.number(id, args, ["mix"], 1);

      for (const value of [drive, tone, mix]) {
        if (typeof value === "string") {
          return { ok: false, error: value };
        }
      }

      return {
        ok: true,
        nodes: [{ kind: "distortion", id, drive: drive as number, tone: tone as number, mix: mix as number }],
      };
    }

    if (kind === "chorus") {
      const rate = PatchNodeBuilder.number(id, args, ["rate", "ratehz"], 1.5);
      const depth = PatchNodeBuilder.number(id, args, ["depth"], 0.5);
      const mix = PatchNodeBuilder.number(id, args, ["mix"], 0.5);

      for (const value of [rate, depth, mix]) {
        if (typeof value === "string") {
          return { ok: false, error: value };
        }
      }

      return {
        ok: true,
        nodes: [{ kind: "chorus", id, rateHz: rate as number, depth: depth as number, mix: mix as number }],
      };
    }

    if (kind === "reverb") {
      const room = PatchNodeBuilder.number(id, args, ["room"], 0.6);
      const damp = PatchNodeBuilder.number(id, args, ["damp"], 0.5);
      const mix = PatchNodeBuilder.number(id, args, ["mix"], 0.35);

      for (const value of [room, damp, mix]) {
        if (typeof value === "string") {
          return { ok: false, error: value };
        }
      }

      return {
        ok: true,
        nodes: [{ kind: "reverb", id, room: room as number, damp: damp as number, mix: mix as number }],
      };
    }

    if (kind === "env") {
      return PatchNodeBuilder.envelope(id, args, target);
    }

    return PatchNodeBuilder.lfo(id, modeWord, args, target);
  }

  private static osc(id: string, modeWord: string | null, args: Map<string, string>): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    const waveform = (modeWord ?? args.get("wave") ?? args.get("waveform") ?? "saw").toLowerCase();
    const level = PatchNodeBuilder.number(id, args, ["level"], 0.7);
    const octave = PatchNodeBuilder.integer(id, args, ["oct", "octave"], 0);
    const semitone = PatchNodeBuilder.integer(id, args, ["semi", "semitone"], 0);
    const fine = PatchNodeBuilder.number(id, args, ["fine", "finecents"], 0);
    const pulse = PatchNodeBuilder.number(id, args, ["pw", "pulsewidth"], 0.5);

    for (const value of [level, octave, semitone, fine, pulse]) {
      if (typeof value === "string") {
        return { ok: false, error: value };
      }
    }

    if (!(waveform in PATCH_WAVEFORMS)) {
      return { ok: false, error: `patch \`${id}\`: unknown waveform \`${waveform}\`` };
    }

    return {
      ok: true,
      nodes: [{
        kind: "osc",
        id,
        waveform: PATCH_WAVEFORMS[waveform]!,
        level: level as number,
        octave: octave as number,
        semitone: semitone as number,
        fineCents: fine as number,
        pulseWidth: pulse as number,
      }],
    };
  }

  private static filter(id: string, modeWord: string | null, args: Map<string, string>): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    const mode = (modeWord ?? args.get("mode") ?? "lp").toLowerCase();
    const cutoff = PatchNodeBuilder.number(id, args, ["cutoff", "cutoffhz"], 1_200);
    const resonance = PatchNodeBuilder.number(id, args, ["res", "resonance"], 0.9);

    for (const value of [cutoff, resonance]) {
      if (typeof value === "string") {
        return { ok: false, error: value };
      }
    }

    if (!(mode in PATCH_FILTER_MODES)) {
      return { ok: false, error: `patch \`${id}\`: unknown filter mode \`${mode}\`` };
    }

    return {
      ok: true,
      nodes: [{ kind: "filter", id, mode: PATCH_FILTER_MODES[mode]!, cutoffHz: cutoff as number, resonance: resonance as number }],
    };
  }

  private static envelope(
    id: string,
    args: Map<string, string>,
    target: { name: import("@/Application/Audio/Types/ModTarget").ModTarget; amount: number } | null,
  ): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    if (target === null) {
      return { ok: false, error: `patch \`${id}\`: env needs a target, e.g. -> amp` };
    }

    const attack = PatchNodeBuilder.number(id, args, ["a", "attack"], 0.01);
    const decay = PatchNodeBuilder.number(id, args, ["d", "decay"], 0.3);
    const sustain = PatchNodeBuilder.number(id, args, ["s", "sustain"], 0.5);
    const release = PatchNodeBuilder.number(id, args, ["r", "release"], 0.3);

    for (const value of [attack, decay, sustain, release]) {
      if (typeof value === "string") {
        return { ok: false, error: value };
      }
    }

    return {
      ok: true,
      nodes: [{
        kind: "env",
        id,
        attackS: attack as number,
        decayS: decay as number,
        sustain: sustain as number,
        releaseS: release as number,
        target: target.name,
        amount: target.amount,
      }],
    };
  }

  private static lfo(
    id: string,
    modeWord: string | null,
    args: Map<string, string>,
    target: { name: import("@/Application/Audio/Types/ModTarget").ModTarget; amount: number } | null,
  ): { ok: true; nodes: PatchNode[] } | { ok: false; error: string }
  {
    if (target === null) {
      return { ok: false, error: `patch \`${id}\`: lfo needs a target, e.g. -> pitch` };
    }

    const shape = (modeWord ?? args.get("shape") ?? "sine").toLowerCase();
    const rate = PatchNodeBuilder.number(id, args, ["rate", "ratehz"], 4);

    if (typeof rate === "string") {
      return { ok: false, error: rate };
    }

    if (!(shape in PATCH_LFO_SHAPES)) {
      return { ok: false, error: `patch \`${id}\`: unknown lfo shape \`${shape}\`` };
    }

    return {
      ok: true,
      nodes: [{ kind: "lfo", id, shape: PATCH_LFO_SHAPES[shape]!, rateHz: rate, target: target.name, amount: target.amount }],
    };
  }

  private static number(id: string, args: Map<string, string>, keys: readonly string[], fallback: number): number | string
  {
    for (const key of keys) {
      const value = args.get(key);

      if (value !== undefined) {
        const parsed = StrictDecimal.parse(value);

        if (parsed === null) {
          return `patch \`${id}\`: ${key} must be a number`;
        }

        return parsed;
      }
    }

    return fallback;
  }

  private static integer(id: string, args: Map<string, string>, keys: readonly string[], fallback: number): number | string
  {
    const value = PatchNodeBuilder.number(id, args, keys, fallback);

    if (typeof value === "string") {
      return value;
    }

    if (!Number.isInteger(value)) {
      return `patch \`${id}\`: ${keys[0]} must be a whole number`;
    }

    return Math.max(-24, Math.min(24, value));
  }
}
