import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SfxVariantReferenceParser } from "@/Application/Audio/Models/SfxVariantReferenceParser";
import type { SfxMetricsEntry } from "@/Application/Ports/Interfaces/AnalysisPort";
import { MAX_PROJECT_SOUNDS } from "@/Application/Projects/Config/ProjectAssetConfig";

import { SFX_MAKE_MAX_TOTAL_VARIANTS } from "../Config/SfxToolConfig";
import type { MakeSfxSet } from "../Interfaces/MakeSfxSet";
import type { MakeSfxSetResult, MakeSfxVariant } from "../Types/MakeSfxResult";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import type { ResolvedSfxSet } from "../Types/ResolvedSfxSet";
import type { SfxLibraryOneShot } from "../Types/SfxLibraryOneShot";
import { AgentSoundEffects } from "./AgentSoundEffects";
import { GeneratedSfxRunner } from "./GeneratedSfxRunner";
import type { MusicToolContext } from "./MusicToolContext";
import { SfxRecipeResolver } from "./SfxRecipeResolver";
import { SfxVariantPlanner } from "./SfxVariantPlanner";
import { ToolErrorMessage } from "./ToolErrorMessage";

export class MakeSfxRunner
{
  static async run(context: MusicToolContext, request: { readonly sets: readonly MakeSfxSet[]; readonly replace: boolean; readonly signal?: AbortSignal }): Promise<NoDawToolOutcome>
  {
    const { replace } = request;
    const snapshot = context.snapshot();

    if (!snapshot.ok) {
      return { ok: false, error: snapshot.error };
    }

    const total = request.sets.reduce((sum, set) => sum + set.count, 0);

    if (total > SFX_MAKE_MAX_TOTAL_VARIANTS) {
      return { ok: false, error: `make_sfx makes at most ${SFX_MAKE_MAX_TOTAL_VARIANTS} variants per call; requested ${total}.` };
    }

    const generator = context.soundGeneration();
    const fellBack = generator === undefined ? request.sets.filter((set) => set.generate !== null).map((set) => set.prefix) : [];
    const resolved = request.sets.map((set) => (set.generate !== null && generator === undefined ? { ...set, description: set.generate, generate: null } : set));
    const sets = resolved.filter((set) => set.generate === null);
    const generating = resolved.filter((set) => set.generate !== null);
    const sounds = context.soundTexts();
    let library: readonly SfxLibraryOneShot[] | null = null;
    const oneShots = (): readonly SfxLibraryOneShot[] => (library ??= SoundPresetCatalog.search("", context.contentLibrary()).filter((preset) => preset.sample !== undefined));
    const generatedNames = generating.flatMap((set) => GeneratedSfxRunner.soundNames(set));
    const taken = generatedNames.find((name) => sounds.has(name));

    if (!replace && taken !== undefined) {
      return { ok: false, error: `Sound \`sfx/${taken}\` already exists; pass replace: true to generate over it.` };
    }

    const groups: ResolvedSfxSet[] = [];
    const planned: { readonly name: string; readonly text: string }[] = [];

    for (const set of sets) {
      let recipe: string;
      let source: "builtin" | "project" | "library" | "inline";

      if (set.recipe !== null) {
        recipe = set.recipe;
        source = "inline";
      } else {
        const resolved = set.description !== null ? SfxRecipeResolver.resolveDescription(set.description, sounds, oneShots()) : SfxRecipeResolver.resolve(set.name ?? "", sounds);

        if (!resolved.ok) {
          const why = fellBack.includes(set.prefix) ? " AI sound generation is off or its model is not installed (Settings, Content), so `generate` was searched as a description." : "";

          return { ok: false, error: `${resolved.error}${why}` };
        }

        recipe = resolved.text;
        source = resolved.source;
      }

      const expanded = SfxVariantPlanner.expand(recipe, set.seed, set.count, context.sfxSources());

      if (!expanded.ok) {
        return { ok: false, error: `set \`${set.prefix}\`: ${expanded.error}` };
      }

      const existing = sounds.get(set.prefix);
      const builtin = SFX_RECIPES.find((entry) => entry.id === set.prefix);

      if (!replace && existing !== undefined && existing !== recipe) {
        return { ok: false, error: `Sound \`sfx/${set.prefix}\` already exists with a different recipe; pass replace: true to replace the whole set.` };
      }

      if (!replace && existing === undefined && builtin !== undefined) {
        return { ok: false, error: `\`sfx/${set.prefix}\` is a built-in sound; pass replace: true to override it.` };
      }

      planned.push({ name: set.prefix, text: recipe });
      groups.push({ set, source, entries: expanded.entries });
    }

    const added = planned.filter((entry) => !sounds.has(entry.name)).length + generatedNames.filter((name) => !sounds.has(name)).length;

    if (sounds.size + added > MAX_PROJECT_SOUNDS) {
      return { ok: false, error: `The project would hold ${sounds.size + added} sounds; the limit is ${MAX_PROJECT_SOUNDS}. Remove some or reuse an existing set.` };
    }

    const analysis = context.analysisPort();
    let metrics: readonly SfxMetricsEntry[] | null = null;

    if (analysis !== undefined && groups.length > 0) {
      try {
        metrics = await analysis.sfxMetrics({ plans: groups.flatMap((group) => group.entries.map((entry) => entry.plan)) });
      } catch (error) {
        return { ok: false, error: `SFX metrics failed: ${ToolErrorMessage.of(error)}` };
      }
    }

    const signal = request.signal === undefined ? {} : { signal: request.signal };
    const generated = generator === undefined || generating.length === 0 ? null : await GeneratedSfxRunner.run(context, { generator, sets: generating, ...signal });

    if (generated !== null && !generated.ok) {
      return { ok: false, error: generated.error };
    }

    for (const entry of planned) {
      try {
        context.setSound(entry.name, entry.text);
      } catch (error) {
        return { ok: false, error: ToolErrorMessage.of(error) };
      }
    }

    await AgentSoundEffects.keepRecipes(
      context,
      groups.map((group, index) => ({
        name: group.set.prefix,
        description: group.set.description ?? "",
        recipe: planned[index]?.text ?? "",
        seed: group.set.seed,
        count: group.entries.length,
      })),
    );

    let offset = 0;

    const recipeResults: MakeSfxSetResult[] = groups.map((group) => {
      const variants: MakeSfxVariant[] = group.entries.map((_entry, index) => {
        const row = metrics?.[offset + index] ?? null;

        return {
          id: SfxVariantReferenceParser.format(`sfx/${group.set.prefix}`, group.set.seed, index + 1),
          durationMs: row?.durationMs ?? null,
          rmsDbfs: row?.rmsDbfs ?? null,
          peakDbfs: row?.peakDbfs ?? null,
          attackMs: row?.attackMs ?? null,
          centroidHz: row?.centroidHz ?? null,
        };
      });

      offset += group.entries.length;

      return {
        prefix: group.set.prefix,
        source: group.source,
        count: group.entries.length,
        seed: group.set.seed,
        variants,
        rmsSpreadDb: MakeSfxRunner.spread(variants.map((variant) => variant.rmsDbfs)),
        peakSpreadDb: MakeSfxRunner.spread(variants.map((variant) => variant.peakDbfs)),
      };
    });

    const results = [...recipeResults, ...(generated?.results ?? [])];
    const names = results.map((result) => `${result.prefix} ${result.count}`).join(", ");

    const spreads = results
      .map((result) => result.rmsSpreadDb)
      .filter((value): value is number => value !== null);

    const widest = spreads.length === 0 ? null : Math.max(...spreads);
    const identical = recipeResults.filter((result) => result.count > 1 && result.rmsSpreadDb === 0 && result.peakSpreadDb === 0).map((result) => result.prefix);
    const identicalNote = identical.length === 0 ? "" : ` Identical variants in ${identical.join(", ")}: the recipe varies nothing; add \`| vary <node>.<field> range=min..max\` lines.`;

    const variantTotal = results.reduce((sum, result) => sum + result.count, 0);

    const summary = `Made ${variantTotal} variants across ${results.length} set${results.length === 1 ? "" : "s"} (${names})${widest === null ? "" : `; widest RMS spread ${widest.toFixed(1)} dB`}${
      metrics === null && groups.length > 0 ? "; metrics need the native runtime" : ""
    }. Each recipe set is one sound (\`sfx/<prefix>\`) with variants \`sfx/<prefix>@<seed>:<n>\`; they persist with the next project save.${
      MakeSfxRunner.generationNote(generated?.ok === true ? generated.credit : null, generating.length, fellBack)
    }${identicalNote}`;

    return {
      ok: true,
      summary,
      data: {
        sets: results,
        metricsMeasured: metrics !== null || results.some((result) => result.variants.some((variant) => variant.rmsDbfs !== null)),
        revision: context.revision(),
      },
    };
  }

  private static generationNote(credit: string | null, generatedSets: number, fellBack: readonly string[]): string
  {
    const parts: string[] = [];

    if (generatedSets > 0) {
      parts.push(` Generated clips are their own sounds \`sfx/<prefix>-<n>\`${credit === null ? "" : ` (${credit})`}.`);
    }

    if (fellBack.length > 0) {
      parts.push(` AI sound generation is off or not installed, so ${fellBack.map((prefix) => `\`${prefix}\``).join(", ")} used the SFX catalog instead.`);
    }

    return parts.join("");
  }

  private static spread(values: readonly (number | null)[]): number | null
  {
    const numbers = values.filter((value): value is number => value !== null);

    return numbers.length < 2 ? null : Math.max(...numbers) - Math.min(...numbers);
  }
}
