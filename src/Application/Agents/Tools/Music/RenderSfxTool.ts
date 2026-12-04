import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import { GeneratedSoundCredits } from "@/Application/Audio/Models/GeneratedSoundCredits";
import type { ExportSfxVariantsResult } from "@/Application/Ports/Interfaces/AnalysisPort";

import {
  SFX_RECIPE_MAX_CHARS,
  SFX_RENDER_DEFAULT_COUNT,
  SFX_RENDER_DEFAULT_SEED,
  SFX_RENDER_DEFAULT_TARGET_RMS_DBFS,
  SFX_RENDER_MAX_TARGET_RMS_DBFS,
  SFX_RENDER_MIN_TARGET_RMS_DBFS,
  SFX_SEED_MAX,
} from "../../Config/SfxToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { SfxRecipeResolver } from "../../Models/SfxRecipeResolver";
import { SfxVariantPlanner } from "../../Models/SfxVariantPlanner";
import { ToolErrorMessage } from "../../Models/ToolErrorMessage";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class RenderSfxTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "render_sfx",
    description:
      "Render seeded one-shot WAV variants of an SFX recipe into a folder (any absolute path, created when missing; default: <Music>/NoDAW/SFX) and return the file paths with measured RMS/peak. Pass `name` (a built-in `sfx/<id>` or a project sound) or inline `recipe`; variants differ through the recipe's `vary` ranges. An existing file is never replaced unless overwrite: true.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      name: { type: "string", description: "Sound reference: `sfx/<id>` from find_sounds or a project sound name." },
      recipe: { type: "string", description: "Inline pipe-grammar patch recipe instead of `name`." },
      seed: { type: "integer", minimum: 0, maximum: SFX_SEED_MAX, description: `Variation seed (default ${SFX_RENDER_DEFAULT_SEED}); the same seed reproduces the same variants.` },
      count: { type: "integer", minimum: 1, maximum: SfxVariantPlanner.MAX_VARIANTS, description: `Variants to render, 1..${SfxVariantPlanner.MAX_VARIANTS} (default ${SFX_RENDER_DEFAULT_COUNT}).` },
      targetRmsDbfs: {
        type: "number",
        minimum: SFX_RENDER_MIN_TARGET_RMS_DBFS,
        maximum: SFX_RENDER_MAX_TARGET_RMS_DBFS,
        description: `Active-window RMS target in dBFS (default ${SFX_RENDER_DEFAULT_TARGET_RMS_DBFS}).`,
      },
      suggestedName: { type: "string", description: "File base name; `<name>_01…N.wav` (or `.mp3`) is written per variant." },
      format: { type: "string", enum: ["wav", "mp3"], description: "wav (default, 16-bit) or mp3." },
      folder: { type: "string", description: "Absolute folder (default: <Music>/NoDAW/SFX)." },
      overwrite: { type: "boolean", description: "Replace files of the same name (default false)." },
    }),
    validateFields: (input) => {
      const name = MusicToolInput.string(input, "name", "name", { max: 128 });
      const recipe = MusicToolInput.string(input, "recipe", "recipe", { max: SFX_RECIPE_MAX_CHARS });

      if (name !== null) {
        return name;
      }

      if (recipe !== null) {
        return recipe;
      }

      if (input["name"] === undefined && input["recipe"] === undefined) {
        return "pass a sound `name` or an inline `recipe`";
      }

      if (input["name"] !== undefined && input["recipe"] !== undefined) {
        return "pass either `name` or `recipe`, not both";
      }

      const problem = MusicToolInput.number(input, "seed", "seed", { integer: true, min: 0, max: SFX_SEED_MAX })
        ?? MusicToolInput.number(input, "count", "count", { integer: true, min: 1, max: SfxVariantPlanner.MAX_VARIANTS })
        ?? MusicToolInput.number(input, "targetRmsDbfs", "targetRmsDbfs", { min: SFX_RENDER_MIN_TARGET_RMS_DBFS, max: SFX_RENDER_MAX_TARGET_RMS_DBFS })
        ?? MusicToolInput.string(input, "suggestedName", "suggestedName", { max: 128 });

      if (problem !== null) {
        return problem;
      }

      if (input["folder"] !== undefined && !AgentToolValidation.nonEmptyString(input["folder"])) {
        return "folder must be a non-empty string";
      }

      return input["overwrite"] !== undefined && typeof input["overwrite"] !== "boolean" ? "overwrite must be a boolean" : null;
    },
  });

  static bind(context: MusicToolContext, dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...RenderSfxTool.definition,
      handle: async (input) => {
        const validation = RenderSfxTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        const analysis = context.analysisPort();

        if (analysis === undefined) {
          return { ok: false, error: "render_sfx needs the native audio runtime; offline rendering is unavailable in dev:web." };
        }

        const inline = typeof input["recipe"] === "string" ? input["recipe"].trim() : null;
        let name: string;
        let recipe: string;
        let variantIndex: number | null = null;
        let variantSeed = typeof input["seed"] === "number" ? input["seed"] : SFX_RENDER_DEFAULT_SEED;
        let variantCount = typeof input["count"] === "number" ? input["count"] : SFX_RENDER_DEFAULT_COUNT;

        if (inline !== null) {
          name = typeof input["suggestedName"] === "string" ? input["suggestedName"] : "sfx";
          recipe = inline;
        } else {
          const resolved = SfxRecipeResolver.resolve(String(input["name"]), context.soundTexts());

          if (!resolved.ok) {
            return { ok: false, error: resolved.error };
          }

          name = resolved.name;
          recipe = resolved.text;

          if (resolved.variant !== null) {
            variantSeed = resolved.variant.seed;
            variantCount = 1;
            variantIndex = resolved.variant.index;
          }
        }

        const seed = variantSeed;
        const count = variantCount;
        const target = typeof input["targetRmsDbfs"] === "number" ? input["targetRmsDbfs"] : undefined;
        const baseName = typeof input["suggestedName"] === "string" ? input["suggestedName"] : name;
        const planned = SfxVariantPlanner.plans(recipe, seed, count, context.sfxSources());

        if (!planned.ok) {
          return { ok: false, error: `recipe is invalid: ${planned.error}` };
        }

        let exported: ExportSfxVariantsResult | null;
        const credits = GeneratedSoundCredits.forSfxExport({ plans: planned.plans, sounds: context.soundTexts(), recipe });

        try {
          exported = await analysis.exportSfxVariants({
            plans: planned.plans,
            baseName,
            folder: typeof input["folder"] === "string" ? input["folder"] : await RenderSfxTool.defaultFolder(services),
            overwrite: input["overwrite"] === true,
            ...(input["format"] === "mp3" ? { format: "mp3" as const } : {}),
            ...(target === undefined ? {} : { targetRmsDbfs: target }),
            ...(credits === null ? {} : { credits }),
          });
        } catch (error) {
          return { ok: false, error: `render_sfx failed: ${ToolErrorMessage.of(error)}` };
        }

        if (exported === null) {
          return { ok: false, error: "nothing was exported" };
        }

        const files = exported.files.map((file) => ({ path: file.path, rmsDbfs: file.rmsDbfs, peakDbfs: file.peakDbfs }));

        let summary: string;

        if (variantIndex === null) {
          summary = `Rendered ${files.length} variant${files.length === 1 ? "" : "s"} into \`${exported.directory}\` (seed ${seed}).`;
        } else {
          summary = `Rendered variant ${variantIndex} of \`sfx/${name}\` (seed ${seed}) into \`${exported.directory}\`.`;
        }

        await access.record(services, "render_sfx", summary);

        return {
          ok: true,
          summary,
          data: { directory: exported.directory, files, seed, count, sound: name, variantIndex, targetRmsDbfs: target ?? SFX_RENDER_DEFAULT_TARGET_RMS_DBFS },
        };
      },
    };
  }

  private static async defaultFolder(services: AssistantFileServices): Promise<string>
  {
    const exports = (await services.studio.assistantLocations()).exports;
    const separator = exports.includes("\\") ? "\\" : "/";

    return `${exports.replace(/[\\/]+$/u, "")}${separator}SFX`;
  }
}
