import { PATCH_ZZFX_FIELDS } from "@/Application/Audio/Config/PatchRecipeVocabulary";
import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";
import { SfxVariationGenerator } from "@/Application/Audio/Models/SfxVariationGenerator";
import { ZzfxParamArray } from "@/Application/Audio/Models/ZzfxParamArray";
import { SOUND_EFFECT_DEFAULT_SEED, SOUND_EFFECT_DEFAULT_VARIANTS } from "@/Application/SoundEffects/Config/SoundEffectConfig";
import { SCORE_PATCH_NAME_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

import { SFX_RECIPE_MAX_CHARS } from "../../Config/SfxToolConfig";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AgentSoundEffects } from "../../Models/AgentSoundEffects";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class WriteSfxTool
{
  private static readonly ZZFX_ARRAY_LENGTH = PATCH_ZZFX_FIELDS.length;
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "write_sfx",
    description:
      "Store a custom SFX recipe in the open project as `sfx/<name>`; tracks reach it with set_sound and a project save writes it into the file. `recipe` is pipe-grammar patch text or a canonical 20-number ZzFX array `{ zzfx: [...] }`. Pass replace: true to overwrite an existing or built-in recipe with the same name.",
    inputSchema: AgentToolValidation.objectSchema({
      name: { type: "string", description: "Sound name matching `[a-z0-9][a-z0-9_-]*`, e.g. `coin2`." },
      recipe: {
        oneOf: [
          { type: "string", description: "Pipe-grammar patch recipe, e.g. `zzfx blip v=5 freq=988 shape=1 a=0.001 decay=0.6 | gain level=2 | env amp a=0.001 d=0.65 s=0 r=0.12 -> amp`." },
          {
            type: "object",
            additionalProperties: false,
            required: ["zzfx"],
            properties: { zzfx: { type: "array", items: { type: "number" }, description: "Canonical 20-number ZzFX array." } },
          },
        ],
        description: "Patch text or `{ zzfx: [...20 numbers] }`.",
      },
      replace: { type: "boolean", description: "Overwrite an existing or built-in recipe with the same name." },
    }, ["name", "recipe"]),
    validateFields: (input) => {
      const name = MusicToolInput.string(input, "name", "name", { required: true, max: 64, pattern: SCORE_PATCH_NAME_PATTERN });

      if (name !== null) {
        return name;
      }

      return WriteSfxTool.validateRecipe(input["recipe"]) ?? MusicToolInput.boolean(input, "replace", "replace");
    },
  });

  private static validateRecipe(value: unknown): string | null
  {
    if (value === undefined) {
      return "recipe is required";
    }

    if (typeof value === "string") {
      if (value.trim() === "") {
        return "recipe must be a non-empty string";
      }

      return value.length > SFX_RECIPE_MAX_CHARS ? `recipe must be at most ${SFX_RECIPE_MAX_CHARS} characters` : null;
    }

    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return "recipe must be patch text or { zzfx: [...] }";
    }

    const record = value as Record<string, unknown>;

    if (Object.keys(record).some((key) => key !== "zzfx")) {
      return "recipe object must only hold zzfx";
    }

    const numbers = record["zzfx"];

    if (!Array.isArray(numbers) || numbers.length !== WriteSfxTool.ZZFX_ARRAY_LENGTH || numbers.some((entry) => typeof entry !== "number" || !Number.isFinite(entry))) {
      return `recipe.zzfx must hold exactly ${WriteSfxTool.ZZFX_ARRAY_LENGTH} finite numbers`;
    }

    return null;
  }

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...WriteSfxTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = WriteSfxTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const name = String(input["name"]);
        const recipeValue = input["recipe"];
        let text: string;

        if (typeof recipeValue === "string") {
          text = recipeValue.trim();
        } else {
          const numbers = (recipeValue as { readonly zzfx: readonly number[] }).zzfx;

          try {
            const params = ZzfxParamArray.toParams(numbers);

            text = SfxVariationGenerator.toText({ nodes: [{ kind: "zzfx", id: "zzfx1", params }], macros: [], varies: [], glideS: 0 });
          } catch (error) {
            return { ok: false, error: `recipe.zzfx is invalid: ${error instanceof Error ? error.message : String(error)}` };
          }
        }

        const parsed = PatchTextParser.parse(text);

        if (!parsed.ok) {
          return { ok: false, error: `recipe is invalid: ${parsed.error}` };
        }

        const sounds = context.soundTexts();
        const existing = sounds.get(name);
        const builtin = SFX_RECIPES.find((recipe) => recipe.id === name);
        const replace = input["replace"] === true;

        if (!replace && existing !== undefined && existing !== text) {
          return { ok: false, error: `Sound \`${name}\` already exists with a different recipe; pass replace: true to overwrite it.` };
        }

        if (!replace && existing === undefined && builtin !== undefined) {
          return { ok: false, error: `\`sfx/${name}\` is a built-in sound; pass replace: true to override it in this project.` };
        }

        try {
          context.setSound(name, text);
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }

        const count = parsed.varies.length > 0 ? SOUND_EFFECT_DEFAULT_VARIANTS : 1;

        void AgentSoundEffects.keepRecipes(context, [{ name, description: "", recipe: text, seed: SOUND_EFFECT_DEFAULT_SEED, count }]);

        const score = ScoreParser.parse({ text: snapshot.score });

        const usedBy = [...score.tracks, ...score.layers]
          .filter((entry) => entry.sound === `sfx/${name}`)
          .map((entry) => entry.name);

        return {
          ok: true,
          summary: `Wrote \`sfx/${name}\`${usedBy.length === 0 ? "" : ` (used by ${usedBy.join(", ")})`}; it persists with the next project save.`,
          data: { name, sound: `sfx/${name}`, recipe: text, usedBy },
        };
      }),
    };
  }
}
