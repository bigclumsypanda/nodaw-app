import type { DrumParams } from "@/Application/Audio/Types/DrumParams";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { SynthParams } from "@/Application/Audio/Types/SynthParams";
import { NumericClamp } from "@/Shared/Lib/Models/NumericClamp";

import { PlanParamAccess } from "./PlanParamAccess";
import { SoundFamilyMacroWriter } from "./SoundFamilyMacroWriter";

export class SoundMacroWriter
{
  private static readonly GLIDING_KINDS: readonly string[] = ["synth", "patch", "dx", "wavetable", "plaits", "elements"];

  static write(instrument: InstrumentPlan, target: string, value: number): void
  {
    if (target === "sound.level") {
      instrument.gainDb = NumericClamp.clamp(value, -60, 24);

      return;
    }

    if (target === "sound.glide" && SoundMacroWriter.GLIDING_KINDS.includes(instrument.kind)) {
      (instrument.params as { glideS: number }).glideS = NumericClamp.clamp(value, 0, 2);

      return;
    }

    if (instrument.kind === "synth") {
      SoundMacroWriter.writeSynth(instrument, target, value);

      return;
    }

    if (instrument.kind === "drum") {
      SoundMacroWriter.writeDrum(instrument, target, value);

      return;
    }

    if (instrument.kind === "patch") {
      SoundMacroWriter.writePatch(instrument, target, value);

      return;
    }

    if (instrument.kind === "dx" || instrument.kind === "wavetable" || instrument.kind === "plaits" || instrument.kind === "rings" || instrument.kind === "elements") {
      SoundFamilyMacroWriter.write(instrument, target, value);
    }
  }

  private static writeSynth(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as SynthParams;

    switch (target) {
      case "sound.cutoff":
        params.filter.cutoffHz = PlanParamAccess.clampCutoff(value);
        break;
      case "sound.resonance":
        params.filter.resonance = NumericClamp.clamp(value, 0.5, 8);
        break;
      case "sound.attack":
        params.ampEnv.attackS = NumericClamp.clamp(value, 0, 30);
        break;
      case "sound.decay":
        params.ampEnv.decayS = NumericClamp.clamp(value, 0, 30);
        break;
      case "sound.sustain":
        params.ampEnv.sustain = NumericClamp.unit(value);
        break;
      case "sound.release":
        params.ampEnv.releaseS = NumericClamp.clamp(value, 0, 30);

        if (params.ampEnv.sustain <= 0.001) {
          params.ampEnv.decayS = NumericClamp.clamp(value, 0, 30);
        }

        break;
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "sound.detune":
        params.detuneCents = NumericClamp.clamp(value, 0, 40);
        break;
      case "sound.sub":
        params.subLevel = NumericClamp.unit(value);
        break;
      case "sound.noise":
        params.noiseLevel = NumericClamp.unit(value);
        break;
      case "sound.width":
        params.spread = NumericClamp.unit(value);
        break;
      case "sound.motion":
        params.lfo.filterAmount = NumericClamp.unit(value);
        break;
      case "sound.vibrato":
        params.lfo.pitchSemitones = NumericClamp.clamp(value, 0, 12);
        break;
      default:
        break;
    }
  }

  private static writeDrum(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as DrumParams;

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "drum.kickTune":
        params.kick.tuneHz = NumericClamp.clamp(value, 20, 120);
        break;
      case "drum.kickDecay":
        params.kick.decayS = NumericClamp.clamp(value, 0.02, 2);
        break;
      case "drum.kickDrive":
        params.kick.drive = NumericClamp.unit(value);
        break;
      case "drum.snareSnap":
        params.snare.snap = NumericClamp.unit(value);
        break;
      case "drum.hatDecay":
        params.hatClosed.decayS = NumericClamp.clamp(value, 0.01, 2);
        params.hatOpen.decayS = NumericClamp.clamp(value * 4, 0.05, 2);
        break;
      case "drum.hatMetallic":
        params.hatClosed.metallic = NumericClamp.unit(value);
        params.hatOpen.metallic = NumericClamp.unit(value);
        break;
      default:
        break;
    }
  }

  private static writePatch(instrument: InstrumentPlan, target: string, value: number): void
  {
    const nodes = PlanParamAccess.patchNodes(instrument);

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;

      case "sound.cutoff": {
        const filter = nodes.find((node) => node.kind === "filter");

        if (filter?.kind === "filter") {
          filter.cutoffHz = PlanParamAccess.clampCutoff(value);
        }

        break;
      }

      case "sound.resonance": {
        const filter = nodes.find((node) => node.kind === "filter");

        if (filter?.kind === "filter") {
          filter.resonance = NumericClamp.clamp(value, 0.5, 8);
        }

        break;
      }

      case "sound.attack":
        SoundMacroWriter.writeAmpEnvelope(nodes, "attackS", value);
        break;
      case "sound.decay":
        SoundMacroWriter.writeAmpEnvelope(nodes, "decayS", value);
        break;
      case "sound.release":
        SoundMacroWriter.writeAmpEnvelope(nodes, "releaseS", value);
        break;

      case "sound.motion": {
        const lfo = nodes.find((node) => node.kind === "lfo");

        if (lfo?.kind === "lfo") {
          lfo.amount = NumericClamp.clamp(value, -12, 12);
        }

        break;
      }

      default:
        PlanParamAccess.writePatchField(nodes, target, value);
        break;
    }
  }

  private static writeAmpEnvelope(nodes: PatchNode[], field: "attackS" | "decayS" | "releaseS", value: number): void
  {
    const env = nodes.find((node) => node.kind === "env" && node.target === "amp");

    if (env?.kind !== "env") {
      return;
    }

    env[field] = NumericClamp.clamp(value, 0, 30);

    if (field === "releaseS" && env.sustain <= 0.001) {
      env.decayS = NumericClamp.clamp(value, 0, 30);
    }
  }
}
