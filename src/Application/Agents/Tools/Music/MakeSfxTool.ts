import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { SCORE_PATCH_NAME_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";

import {
  SFX_GENERATE_DEFAULT_SECONDS,
  SFX_GENERATE_MAX_CLIPS_PER_SET,
  SFX_GENERATE_MAX_SECONDS,
  SFX_GENERATE_MAX_TOTAL_CLIPS,
  SFX_GENERATE_MIN_SECONDS,
  SFX_MAKE_DEFAULT_COUNT,
  SFX_MAKE_MAX_DESCRIPTION_CHARS,
  SFX_MAKE_MAX_PREFIX_CHARS,
  SFX_MAKE_MAX_SETS,
  SFX_MAKE_MAX_TOTAL_VARIANTS,
  SFX_RECIPE_MAX_CHARS,
  SFX_RENDER_DEFAULT_SEED,
  SFX_SEED_MAX,
} from "../../Config/SfxToolConfig";
import type { MakeSfxSet } from "../../Interfaces/MakeSfxSet";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { MakeSfxRunner } from "../../Models/MakeSfxRunner";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { SfxVariantPlanner } from "../../Models/SfxVariantPlanner";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class MakeSfxTool
{
  private static readonly GENERATE_TEXT =
    " With AI sound generation on, an entry may instead take `generate` (what the sound is, e.g. `heavy wooden door slams in a stone hall`) plus `seconds`, `count` and `seed`: the local model makes recorded-sounding audio (foley, creatures, weather, machines, ambiences) and each clip becomes its own sound `sfx/<prefix>-<n>`. Generated audio is stored in the project and is what plays; the prompt and seed are kept for regenerating, which may sound different with another model version.";

  static readonly definition = MakeSfxTool.define(false);

  private static readonly generatingDefinition = MakeSfxTool.define(true);

  private static define(generation: boolean): ReturnType<typeof AgentToolValidation.defineMutationTool>
  {
    const kinds = generation ? "name, recipe, description or generate" : "name, recipe or description";
    const generateText = generation ? MakeSfxTool.GENERATE_TEXT : "";

    return AgentToolValidation.defineMutationTool({
      name: "make_sfx",
      description:
        `Create whole SFX sets in one call: every entry takes exactly one of \`name\` (built-in \`sfx/<id>\`, recorded library one-shot \`sfx/lib/<category>/<name>\` from find_sounds or project sound), an inline \`recipe\`, or a free-text \`description\` resolved through the SFX catalog (built-ins sfx/coin and sfx/laser, the user's sound effects, then the installed library one-shots by their words), plus \`prefix\` and \`count\`. It stores one sound per set (\`sfx/<prefix>\`) and returns variants as \`sfx/<prefix>@<seed>:<n>\` with duration, RMS, peak, attack and centroid. Use one call for a whole request (e.g. 8 UI clicks + 6 sword swings + 4 coin pickups = three entries); render_sfx writes WAV files when audio is needed.${generateText}`,
      inputSchema: AgentToolValidation.objectSchema({
        sets: {
          type: "array",
          description: "One entry per sound set; variants resolve as `sfx/<prefix>@<seed>:<n>`.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["prefix"],
            properties: {
              name: { type: "string", description: "Built-in `sfx/<id>`, a recorded `sfx/lib/…` one-shot from find_sounds or a project sound to vary." },
              recipe: { type: "string", description: "Inline pipe-grammar recipe instead of `name`/`description`." },
              description: { type: "string", description: "Free text (e.g. `sword swing`) resolved through the SFX catalog by tags and description." },
              ...(generation ? MakeSfxTool.generateProperties() : {}),
              prefix: { type: "string", description: "Base asset name matching `[a-z0-9][a-z0-9_-]*`, e.g. `ui-click`." },
              count: { type: "integer", minimum: 1, maximum: SfxVariantPlanner.MAX_VARIANTS, description: `Variants (default ${SFX_MAKE_DEFAULT_COUNT}).` },
              seed: { type: "integer", minimum: 0, maximum: SFX_SEED_MAX, description: `Variation seed (default ${SFX_RENDER_DEFAULT_SEED}); the same seed reproduces the same set.` },
            },
          },
        },
        replace: { type: "boolean", description: "Overwrite existing project sounds with the same names." },
      }, ["sets"]),
      validateFields: (input) => {
        const setsProblem = MakeSfxTool.validateSets(input["sets"], kinds);

        if (setsProblem !== null) {
          return setsProblem;
        }

        return MusicToolInput.boolean(input, "replace", "replace");
      },
    });
  }

  private static generateProperties(): Record<string, unknown>
  {
    return {
      generate: { type: "string", description: "What the sound is, for the local text-to-audio model (AI sound generation)." },
      seconds: { type: "number", minimum: SFX_GENERATE_MIN_SECONDS, maximum: SFX_GENERATE_MAX_SECONDS, description: `Length of each generated clip (default ${SFX_GENERATE_DEFAULT_SECONDS}).` },
    };
  }

  private static validateSets(value: unknown, kinds: string): string | null
  {
    if (!Array.isArray(value)) {
      return "sets must be an array";
    }

    if (value.length === 0) {
      return "sets must not be empty";
    }

    if (value.length > SFX_MAKE_MAX_SETS) {
      return `sets must hold at most ${SFX_MAKE_MAX_SETS} entries`;
    }

    const prefixes = new Set<string>();
    let total = 0;
    let clips = 0;

    for (const [index, entry] of value.entries()) {
      const item = `sets[${index}]`;
      const recordProblem = MusicToolInput.record(entry, item);

      if (recordProblem !== null) {
        return recordProblem;
      }

      const set = entry as Record<string, unknown>;
      const name = MusicToolInput.string(set, "name", `${item}.name`, { max: 128 });

      if (name !== null) {
        return name;
      }

      const recipe = MusicToolInput.string(set, "recipe", `${item}.recipe`, { max: SFX_RECIPE_MAX_CHARS });

      if (recipe !== null) {
        return recipe;
      }

      const description = MusicToolInput.string(set, "description", `${item}.description`, { max: SFX_MAKE_MAX_DESCRIPTION_CHARS });

      if (description !== null) {
        return description;
      }

      const generateProblem = MakeSfxTool.validateGenerate(set, item);

      if (generateProblem !== null) {
        return generateProblem;
      }

      const provided = ["name", "recipe", "description", "generate"].filter((key) => set[key] !== undefined).length;

      if (provided > 1) {
        return `${item}: pass exactly one of ${kinds}`;
      }

      if (provided === 0) {
        return `${item}: pass one of ${kinds} (built-ins: ${SFX_RECIPES.map((entry) => `sfx/${entry.id}`).join(", ")})`;
      }

      const prefix = MusicToolInput.string(set, "prefix", `${item}.prefix`, { required: true, max: SFX_MAKE_MAX_PREFIX_CHARS, pattern: SCORE_PATCH_NAME_PATTERN });

      if (prefix !== null) {
        return prefix;
      }

      if (prefixes.has(String(set["prefix"]))) {
        return `${item}.prefix is used by another set`;
      }

      prefixes.add(String(set["prefix"]));

      const count = MusicToolInput.number(set, "count", `${item}.count`, { integer: true, min: 1, max: SfxVariantPlanner.MAX_VARIANTS });

      if (count !== null) {
        return count;
      }

      const seed = MusicToolInput.number(set, "seed", `${item}.seed`, { integer: true, min: 0, max: SFX_SEED_MAX });

      if (seed !== null) {
        return seed;
      }

      const variants = typeof set["count"] === "number" ? set["count"] : SFX_MAKE_DEFAULT_COUNT;

      total += variants;
      clips += set["generate"] === undefined ? 0 : variants;
    }

    if (clips > SFX_GENERATE_MAX_TOTAL_CLIPS) {
      return `generate at most ${SFX_GENERATE_MAX_TOTAL_CLIPS} clips per call`;
    }

    return total > SFX_MAKE_MAX_TOTAL_VARIANTS ? `sets hold at most ${SFX_MAKE_MAX_TOTAL_VARIANTS} variants per call` : null;
  }

  private static validateGenerate(set: Record<string, unknown>, item: string): string | null
  {
    const generate = MusicToolInput.string(set, "generate", `${item}.generate`, { max: SFX_MAKE_MAX_DESCRIPTION_CHARS });

    if (generate !== null) {
      return generate;
    }

    const seconds = MusicToolInput.number(set, "seconds", `${item}.seconds`, { min: SFX_GENERATE_MIN_SECONDS, max: SFX_GENERATE_MAX_SECONDS });

    if (seconds !== null) {
      return seconds;
    }

    if (set["seconds"] !== undefined && set["generate"] === undefined) {
      return `${item}.seconds applies to generate only`;
    }

    const tooMany = set["generate"] !== undefined && typeof set["count"] === "number" && set["count"] > SFX_GENERATE_MAX_CLIPS_PER_SET;

    return tooMany ? `${item}: generate at most ${SFX_GENERATE_MAX_CLIPS_PER_SET} clips per set` : null;
  }

  private static parseSets(value: unknown): MakeSfxSet[]
  {
    return (value as Record<string, unknown>[]).map((set) => ({
      name: typeof set["name"] === "string" ? set["name"] : null,
      recipe: typeof set["recipe"] === "string" ? set["recipe"].trim() : null,
      description: typeof set["description"] === "string" ? set["description"].trim() : null,
      generate: typeof set["generate"] === "string" ? set["generate"].trim() : null,
      seconds: typeof set["seconds"] === "number" ? set["seconds"] : SFX_GENERATE_DEFAULT_SECONDS,
      prefix: String(set["prefix"]),
      count: typeof set["count"] === "number" ? set["count"] : SFX_MAKE_DEFAULT_COUNT,
      seed: typeof set["seed"] === "number" ? set["seed"] : SFX_RENDER_DEFAULT_SEED,
    }));
  }

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    const definition = context.soundGeneration() === undefined ? MakeSfxTool.definition : MakeSfxTool.generatingDefinition;

    return {
      ...definition,
      handle: async (input, handler) => {
        const validation = definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        return MakeSfxRunner.run(context, { sets: MakeSfxTool.parseSets(input["sets"]), replace: input["replace"] === true, signal: handler.signal });
      },
    };
  }
}
