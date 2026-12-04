import type { DxParams } from "@/Application/Audio/Types/DxParams";
import type { ElementsParams } from "@/Application/Audio/Types/ElementsParams";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { PlaitsParams } from "@/Application/Audio/Types/PlaitsParams";
import type { RingsParams } from "@/Application/Audio/Types/RingsParams";
import type { WavetableParams } from "@/Application/Audio/Types/WavetableParams";
import { NumericClamp } from "@/Shared/Lib/Models/NumericClamp";

export class SoundFamilyMacroWriter
{
  static write(instrument: InstrumentPlan, target: string, value: number): void
  {
    switch (instrument.kind) {
      case "dx":
        SoundFamilyMacroWriter.writeDx(instrument, target, value);
        break;
      case "wavetable":
        SoundFamilyMacroWriter.writeWavetable(instrument, target, value);
        break;
      case "plaits":
        SoundFamilyMacroWriter.writePlaits(instrument, target, value);
        break;
      case "rings":
        SoundFamilyMacroWriter.writeRings(instrument, target, value);
        break;
      case "elements":
        SoundFamilyMacroWriter.writeElements(instrument, target, value);
        break;
      default:
        break;
    }
  }

  private static voicesFromWidth(value: number): number
  {
    return NumericClamp.clamp(Math.round(1 + NumericClamp.unit(value) * 7), 1, 8);
  }

  private static writeDx(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as DxParams;

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "sound.cutoff":
        params.brightness = NumericClamp.unit(value);
        break;
      case "sound.attack":
        params.attack = NumericClamp.clamp(value, -1, 1);
        break;
      case "sound.release":
        params.release = NumericClamp.clamp(value, -1, 1);
        break;
      case "sound.drive":
        params.character = NumericClamp.clamp(value, -1, 1);
        break;
      case "sound.motion":
        params.motion = NumericClamp.unit(value);
        break;
      case "sound.detune":
        params.fineCents = NumericClamp.clamp(value, -100, 100);
        break;
      default:
        break;
    }
  }

  private static writeRings(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as RingsParams;

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "sound.cutoff":
        params.brightness = NumericClamp.unit(value);
        break;
      case "sound.decay":
        params.damping = NumericClamp.unit(value);
        break;
      case "sound.release":
        params.releaseDamping = NumericClamp.unit(value);
        break;
      case "sound.drive":
        params.position = NumericClamp.unit(value);
        break;
      case "sound.tone":
        params.structure = NumericClamp.unit(value);
        break;
      case "sound.width":
        params.width = NumericClamp.unit(value);
        break;
      case "sound.detune":
        params.fineCents = NumericClamp.clamp(value, -100, 100);
        break;
      default:
        break;
    }
  }

  private static writeElements(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as ElementsParams;

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "sound.cutoff":
        params.brightness = NumericClamp.unit(value);
        break;
      case "sound.decay":
        params.damping = NumericClamp.unit(value);
        break;
      case "sound.tone":
        params.geometry = NumericClamp.unit(value);
        break;
      case "sound.drive":
        params.position = NumericClamp.unit(value);
        break;
      case "sound.motion":
        params.bowTimbre = NumericClamp.unit(value);
        params.blowTimbre = NumericClamp.unit(value);
        break;
      case "sound.attack":
        params.contour = NumericClamp.unit(value);
        break;
      case "sound.detune":
        params.fineCents = NumericClamp.clamp(value, -100, 100);
        break;
      default:
        break;
    }
  }

  private static writeWavetable(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as WavetableParams;

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "sound.cutoff":
        params.position = NumericClamp.unit(value);
        break;
      case "sound.motion":
        params.morphLfoAmount = NumericClamp.unit(value);
        break;
      case "sound.width":
        params.voices = SoundFamilyMacroWriter.voicesFromWidth(value);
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
      case "sound.detune":
        params.fineCents = NumericClamp.clamp(value, -100, 100);
        break;
      default:
        break;
    }
  }

  private static writePlaits(instrument: InstrumentPlan, target: string, value: number): void
  {
    const params = instrument.params as PlaitsParams;

    switch (target) {
      case "sound.level":
        instrument.gainDb = NumericClamp.clamp(value, -60, 24);
        break;
      case "sound.cutoff":
        params.timbre = NumericClamp.unit(value);
        break;
      case "sound.motion":
        params.morph = NumericClamp.unit(value);
        break;
      case "sound.width":
        params.voices = SoundFamilyMacroWriter.voicesFromWidth(value);
        break;
      case "sound.detune":
        params.fineCents = NumericClamp.clamp(value, -100, 100);
        break;
      default:
        break;
    }
  }
}
