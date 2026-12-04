import type { FilterMode } from "@/Application/Audio/Types/FilterMode";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { PatchParams } from "@/Application/Audio/Types/PatchParams";
import { DeterministicRandom } from "@/Domain/Music/Expansion/Models/DeterministicRandom";
import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

import { PATCH_TARGET_NAMES, PATCH_ZZFX_FIELDS } from "../Config/PatchRecipeVocabulary";
import { PROJECT_SAMPLE_PATH } from "../Config/SampleSourceConfig";
import { PlanParamAccess } from "./PlanParamAccess";
import { ZzfxParamArray } from "./ZzfxParamArray";

// Variants are deterministic: key v${seed}:${index}:${node}.${param} hashed with FNV-1a + mulberry32; same seed and index, same recipe.
export class SfxVariationGenerator
{
  static readonly MAX_VARIANTS = 16;

  static generate(params: PatchParams, seed: number, count: number): PatchParams[]
  {
    const requested = Number.isFinite(count) ? Math.floor(count) : 1;
    const bounded = Math.max(1, Math.min(SfxVariationGenerator.MAX_VARIANTS, requested));

    return Array.from({ length: bounded }, (_unused, index) => SfxVariationGenerator.variant(params, seed, index));
  }

  static toText(params: PatchParams): string
  {
    const n = (value: number): string => StrictDecimal.format(value);
    const lines = params.nodes.map((node) => SfxVariationGenerator.nodeText(node));

    for (const macro of params.macros) {
      lines.push(`param ${macro.name} = ${macro.node}.${macro.param} range=${n(macro.min)}..${n(macro.max)} curve=${macro.curve === "exp" ? "exp" : "lin"} default=${n(macro.default)}`);
    }

    for (const vary of params.varies) {
      lines.push(`vary ${vary.node}.${vary.param} range=${n(vary.min)}..${n(vary.max)}`);
    }

    return lines.join(" | ");
  }

  private static variant(params: PatchParams, seed: number, index: number): PatchParams
  {
    const nodes = structuredClone(params.nodes);

    for (const declaration of params.varies) {
      const target = `${declaration.node}.${declaration.param}`;
      const value = DeterministicRandom.valueForKey(`v${seed}:${index}:${target}`);

      PlanParamAccess.writePatchField(nodes, target, declaration.min + value * (declaration.max - declaration.min));
    }

    return {
      nodes,
      macros: structuredClone(params.macros),
      varies: structuredClone(params.varies),
      glideS: params.glideS,
    };
  }

  private static nodeText(node: PatchNode): string
  {
    const n = (value: number): string => StrictDecimal.format(value);

    switch (node.kind) {
      case "osc":
        return `osc ${node.id} ${node.waveform} level=${n(node.level)} oct=${n(node.octave)} semi=${n(node.semitone)} fine=${n(node.fineCents)} pw=${n(node.pulseWidth)}`;
      case "noise":
        return `noise ${node.id} level=${n(node.level)}`;
      case "sample":
        return `sample ${node.id} ${SfxVariationGenerator.sampleSource(node)} level=${n(node.level)} tune=${n(node.tuneCents)} start=${n(node.startS)} keytrack=${node.keytrack ? "on" : "off"}`;

      case "zzfx": {
        const values = ZzfxParamArray.toArray(node.params);

        return `zzfx ${node.id} ${PATCH_ZZFX_FIELDS.map((entry, index) => `${entry.aliases[0] ?? entry.field}=${n(values[index] ?? 0)}`).join(" ")}`;
      }

      case "filter":
        return `filter ${node.id} ${SfxVariationGenerator.filterWord(node.mode)} cutoff=${n(node.cutoffHz)} res=${n(node.resonance)}`;
      case "gain":
        return `gain ${node.id} level=${n(node.level)}`;
      case "delay":
        return `delay ${node.id} frames=${n(node.frames)} mix=${n(node.mix)} feedback=${n(node.feedback)}`;
      case "mix":
        return `mix ${node.id} with=${node.source} level=${n(node.level)}`;
      case "distortion":
        return `distortion ${node.id} drive=${n(node.drive)} tone=${n(node.tone)} mix=${n(node.mix)}`;
      case "chorus":
        return `chorus ${node.id} rate=${n(node.rateHz)} depth=${n(node.depth)} mix=${n(node.mix)}`;
      case "reverb":
        return `reverb ${node.id} room=${n(node.room)} damp=${n(node.damp)} mix=${n(node.mix)}`;
      case "env":
        return `env ${node.id} a=${n(node.attackS)} d=${n(node.decayS)} s=${n(node.sustain)} r=${n(node.releaseS)} -> ${PATCH_TARGET_NAMES[node.target]} amount=${n(node.amount)}`;
      case "lfo":
        return `lfo ${node.id} ${node.shape} rate=${n(node.rateHz)} -> ${PATCH_TARGET_NAMES[node.target]} amount=${n(node.amount)}`;
    }
  }

  private static sampleSource(node: PatchNode & { readonly kind: "sample" }): string
  {
    if (node.sound !== "") {
      return `sound=${node.sound}`;
    }

    if (node.path.startsWith(PROJECT_SAMPLE_PATH)) {
      return `asset=${node.path.slice(PROJECT_SAMPLE_PATH.length)}`;
    }

    return `path=${node.path}`;
  }

  private static filterWord(mode: FilterMode): string
  {
    if (mode === "lowpass") {
      return "lp";
    }

    if (mode === "highpass") {
      return "hp";
    }

    return "bp";
  }
}
