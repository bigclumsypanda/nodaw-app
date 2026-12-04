import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";
import type { SoundMacroTable } from "@/Application/Audio/Interfaces/SoundMacroTable";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { PatchMacroDecl } from "@/Application/Audio/Types/PatchMacroDecl";
import type { SynthParams } from "@/Application/Audio/Types/SynthParams";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { NumericClamp } from "@/Shared/Lib/Models/NumericClamp";

import { PlanParamAccess } from "./PlanParamAccess";
import { SoundMacroWriter } from "./SoundMacroWriter";

export class SoundMacroMapper
{
  static readonly GLIDE_BINDING: SoundMacroBinding = { target: "sound.glide", min: 0, max: 0.5, curve: "linear", default: 0.12 };

  static readonly DEFAULT_BINDINGS: Readonly<Record<string, SoundMacroBinding>> = {
    "sound.cutoff": { target: "sound.cutoff", min: 20, max: 20_000, curve: "exp", default: 0.5 },
    "sound.resonance": { target: "sound.resonance", min: 0.5, max: 8, curve: "linear", default: 0.3 },
    "sound.attack": { target: "sound.attack", min: 0.001, max: 10, curve: "linear", default: 0.2 },
    "sound.decay": { target: "sound.decay", min: 0.01, max: 10, curve: "linear", default: 0.3 },
    "sound.sustain": { target: "sound.sustain", min: 0, max: 1, curve: "linear", default: 0.5 },
    "sound.release": { target: "sound.release", min: 0.01, max: 10, curve: "linear", default: 0.3 },
    "sound.level": { target: "sound.level", min: -24, max: 6, curve: "linear", default: 0.72 },
    "sound.motion": { target: "sound.motion", min: 0, max: 1, curve: "linear", default: 0.3 },
    "sound.width": { target: "sound.width", min: 0, max: 1, curve: "linear", default: 0.5 },
    "sound.glide": SoundMacroMapper.GLIDE_BINDING,
  };

  static apply(instrument: InstrumentPlan, source: SoundMacroTable | null, macros: readonly MacroDef[]): void
  {
    for (const macro of macros) {
      const binding = SoundMacroMapper.bindingFor(source, macro);

      if (binding === undefined) {
        continue;
      }

      const value = SoundMacroMapper.mapValue(binding, SoundMacroMapper.normalizedValue(macro, binding));

      SoundMacroWriter.write(instrument, binding.target, value);
    }
  }

  static applyBrightness(instrument: InstrumentPlan, brightness: number): boolean
  {
    const scale = 0.25 + 1.75 * NumericClamp.unit(brightness);

    if (instrument.kind === "synth") {
      const params = instrument.params as SynthParams;

      params.filter.cutoffHz = PlanParamAccess.clampCutoff(params.filter.cutoffHz * scale);

      return true;
    }

    if (instrument.kind === "patch") {
      for (const node of PlanParamAccess.patchNodes(instrument)) {
        if (node.kind === "filter") {
          node.cutoffHz = PlanParamAccess.clampCutoff(node.cutoffHz * scale);
        }
      }

      return true;
    }

    return false;
  }

  static resolveTarget(source: SoundMacroTable | null, macros: readonly MacroDef[], target: string): number | null
  {
    for (const macro of macros) {
      const binding = SoundMacroMapper.bindingFor(source, macro);

      if (binding === undefined || binding.target !== target) {
        continue;
      }

      return SoundMacroMapper.mapValue(binding, SoundMacroMapper.normalizedValue(macro, binding));
    }

    return null;
  }

  static tableFor(declarations: readonly PatchMacroDecl[]): SoundMacroTable | null
  {
    if (declarations.length === 0) {
      return null;
    }

    const bindings: Record<string, SoundMacroBinding> = { ...SoundMacroMapper.DEFAULT_BINDINGS };

    for (const declaration of declarations) {
      bindings[declaration.name] = SoundMacroMapper.bindingFromDeclaration(declaration);
    }

    return { macros: bindings };
  }

  static bindingFromDeclaration(declaration: PatchMacroDecl): SoundMacroBinding
  {
    let normalized: number;

    if (declaration.curve === "exp" && declaration.min > 0) {
      normalized = Math.log(declaration.default / declaration.min) / Math.log(declaration.max / declaration.min);
    } else {
      normalized = (declaration.default - declaration.min) / (declaration.max - declaration.min);
    }

    return {
      target: `${declaration.node}.${declaration.param}`,
      min: declaration.min,
      max: declaration.max,
      curve: declaration.curve,
      default: NumericClamp.unit(normalized),
    };
  }

  private static bindingFor(source: SoundMacroTable | null, macro: MacroDef): SoundMacroBinding | undefined
  {
    if (source === null) {
      return SoundMacroMapper.DEFAULT_BINDINGS[macro.target];
    }

    const byName = source.macros[macro.name];

    if (byName === null) {
      return undefined;
    }

    if (byName !== undefined) {
      return byName;
    }

    const byTarget = Object.values(source.macros).find((binding) => binding !== null && binding.target === macro.target);

    if (byTarget === undefined && macro.target === "sound.glide") {
      return SoundMacroMapper.GLIDE_BINDING;
    }

    return byTarget ?? undefined;
  }

  private static normalizedValue(macro: MacroDef, binding: SoundMacroBinding): number
  {
    const raw = macro.defaultValue === null ? Number.NaN : Number.parseFloat(macro.defaultValue);

    if (!Number.isFinite(raw)) {
      return binding.default;
    }

    const range = macro.range?.split("..").map((part) => Number.parseFloat(part));

    if (range === undefined || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1])) {
      return NumericClamp.unit(raw);
    }

    const min = Math.min(range[0]!, range[1]!);
    const max = Math.max(range[0]!, range[1]!);

    if (max <= min) {
      return NumericClamp.unit(raw);
    }

    if (macro.curve === "exp" && min > 0) {
      return NumericClamp.unit(Math.log(raw / min) / Math.log(max / min));
    }

    return NumericClamp.unit((raw - min) / (max - min));
  }

  private static mapValue(binding: SoundMacroBinding, value01: number): number
  {
    const normalized = NumericClamp.unit(value01);

    if (binding.curve === "exp" && binding.min > 0 && binding.max > binding.min) {
      return binding.min * Math.pow(binding.max / binding.min, normalized);
    }

    return binding.min + (binding.max - binding.min) * normalized;
  }
}
