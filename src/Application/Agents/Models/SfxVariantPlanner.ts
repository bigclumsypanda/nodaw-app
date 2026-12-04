import { DxRecipeParser } from "@/Application/Audio/Models/DxRecipeParser";
import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { SfxVariationGenerator } from "@/Application/Audio/Models/SfxVariationGenerator";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { NO_SFX_SOURCES } from "../Config/SfxToolConfig";
import type { SfxVariantSources } from "../Interfaces/SfxVariantSources";
import type { SfxVariantEntry } from "../Types/SfxVariantEntry";

export class SfxVariantPlanner
{
  static readonly MAX_VARIANTS = SfxVariationGenerator.MAX_VARIANTS;

  static expand(
    recipe: string,
    seed: number,
    count: number,
    sources: SfxVariantSources = NO_SFX_SOURCES,
  ): { readonly ok: true; readonly entries: SfxVariantEntry[] } | { readonly ok: false; readonly error: string }
  {
    if (DxRecipeParser.isRecipe(recipe)) {
      return SfxVariantPlanner.voice(recipe, sources);
    }

    const parsed = PatchTextParser.parse(recipe);

    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }

    const variants = SfxVariationGenerator.generate({ nodes: parsed.nodes, macros: parsed.macros, varies: parsed.varies, glideS: 0 }, seed, count);
    const entries: SfxVariantEntry[] = [];

    for (const [index, variant] of variants.entries()) {
      const compiled = SfxVariantPlanner.compile(SfxVariationGenerator.toText(variant), sources);

      if (!compiled.ok) {
        return { ok: false, error: `variant ${index + 1}: ${compiled.error}` };
      }

      entries.push({
        text: SfxVariationGenerator.toText({ nodes: variant.nodes, macros: variant.macros, varies: [], glideS: 0 }),
        plan: compiled.plan,
      });
    }

    return { ok: true, entries };
  }

  static plans(
    recipe: string,
    seed: number,
    count: number,
    sources: SfxVariantSources = NO_SFX_SOURCES,
  ): { readonly ok: true; readonly plans: RenderPlan[] } | { readonly ok: false; readonly error: string }
  {
    const expanded = SfxVariantPlanner.expand(recipe, seed, count, sources);

    return expanded.ok ? { ok: true, plans: expanded.entries.map((entry) => entry.plan) } : expanded;
  }

  private static voice(recipe: string, sources: SfxVariantSources): { readonly ok: true; readonly entries: SfxVariantEntry[] } | { readonly ok: false; readonly error: string }
  {
    const parsed = DxRecipeParser.parse(recipe);

    if (!parsed.ok) {
      return parsed;
    }

    const line = recipe.split("\n").map((part) => part.trim()).filter((part) => part !== "").join(" | ");
    const compiled = SfxVariantPlanner.compile(line, sources);

    return compiled.ok ? { ok: true, entries: [{ text: recipe, plan: compiled.plan }] } : compiled;
  }

  private static compile(recipeLine: string, sources: SfxVariantSources): { readonly ok: true; readonly plan: RenderPlan } | { readonly ok: false; readonly error: string }
  {
    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:1
chords A: I
track sfxgen sound=patch/sfxgen role=fx
patch sfxgen = ${recipeLine}
sfxgen A line "1"
`;

    const score = ScoreParser.parse({ text });

    if (score.diagnostics.length > 0) {
      return { ok: false, error: score.diagnostics[0]?.message ?? "the recipe does not parse as a score patch" };
    }

    const performed = ExpansionEngine.expand(score);

    if (performed.diagnostics.length > 0) {
      return { ok: false, error: performed.diagnostics[0]?.message ?? "the one-shot clip does not expand" };
    }

    const compiled = RenderPlanCompiler.compile({ score, performed, dependencies: [], projectSamples: sources.samples, ...(sources.content === null ? {} : { content: sources.content }) });
    const warning = compiled.warnings[0];

    if (warning !== undefined) {
      return { ok: false, error: warning.message };
    }

    return { ok: true, plan: compiled.plan };
  }
}
