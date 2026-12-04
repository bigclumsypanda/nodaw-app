import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { SfxVariantReferenceParser } from "@/Application/Audio/Models/SfxVariantReferenceParser";
import { SoundRecipeCompiler } from "@/Application/Audio/Models/SoundRecipeCompiler";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { MACRO_NAME_SCHEMA, MACRO_TARGET_SCHEMA } from "../../Config/MacroTargetSchema";
import { PLUGIN_EXPRESSION_SCHEMA } from "../../Config/ToolSchemaFragments";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AgentSoundEffects } from "../../Models/AgentSoundEffects";
import { GearToolCommands } from "../../Models/GearToolCommands";
import { MacroCommands } from "../../Models/MacroCommands";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { NewTrackRoles } from "../../Models/NewTrackRoles";
import { PluginSoundGuidance } from "../../Models/PluginSoundGuidance";
import { SetSoundExpressions } from "../../Models/SetSoundExpressions";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";
import { SetSoundInput } from "./SetSoundInput";

export class SetSoundTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "set_sound",
    description:
      "Assign a sound to a track (with `role`, a new track): a library preset from find_sounds (including built-in `sfx/<id>` and installed plugin presets `plugin/<plugin>/<preset>`, which get audible macros automatically, and the user's library sounds `plugin-library/<id>`, copied with their controls and articulations; an effect preset becomes the track's chain: it replaces the instrument chain such as an amp, keeps the instrument and plays after it), a project sound stored by write_sfx (`sfx/<name>`), or a custom patch recipe (`patch` with a recipe text; a recipe starting with `dx` is a six-operator FM voice: `dx algorithm=5 feedback=6 | op1 coarse=1 level=99 rates=96,25,25,67 levels=99,75,0,0 | op2 …`). `amp`/`cab` put the user's own amp capture or cabinet IR (an id from find_sounds source=amp|cab) in place of the chain's amp or cabinet, on any track. `params` set a plugin instrument's own parameters, with its preset or alone for the plugin sound the track plays: by id or exact name (find_sounds details lists them), a number in the plugin's range or its own words like \"800 Hz\"; the result says what the plugin read back. `expression` {cc, fine} picks the MIDI controller a plugin instrument gets the score's expression curve on (default CC11; 2 for breath-controlled ones such as SWAM; fine: true sends 14-bit pairs on CC and CC+32 for a plugin set to 14-bit expression). Echo the revision from get_song.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      sounds: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["track"],
          properties: {
            track: { type: "string" },
            preset: { type: "string", "x-aliases": ["sound"], description: "Preset id from find_sounds, e.g. `synth/warm-pad`." },
            role: { type: "string", description: "Only for a track that does not exist yet: its role (bass, pad, keys, lead, arp, drums, fx); the track is created." },
            amp: { type: "string", description: "Amp capture: an id from find_sounds source=amp (`amp/<name>`, added to the project), a declared alias, `none` or `default` (the chain's own)." },
            cab: { type: "string", description: "Cabinet IR: an id from find_sounds source=cab (`cab/<name>`), a declared alias, `none` or `default`." },
            patch: {
              type: "object",
              additionalProperties: false,
              required: ["name", "recipe"],
              description: "Custom patch: `name` (a-z, 0-9, -, _) and `recipe` (osc saw level=0.7 | filter lp cutoff=1200 | env amp a=0.01 d=0.3 s=0.5 r=0.3 -> amp).",
              properties: {
                name: { type: "string" },
                recipe: { type: "string" },
              },
            },
            params: { type: "object", description: "A plugin instrument's parameters by id or name: numbers, or the plugin's own words (\"800 Hz\")." },
            expression: PLUGIN_EXPRESSION_SCHEMA,
            macros: {
              type: "array",
              description: "User-facing controls; declare them by default.",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["name", "target"],
                properties: {
                  name: MACRO_NAME_SCHEMA,
                  target: MACRO_TARGET_SCHEMA,
                  range: { type: "string" },
                  curve: { type: "string", enum: ["lin", "exp", "log"] },
                  default: { type: "string" },
                },
              },
            },
          },
        },
      },
    }, ["sounds"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });
      const sounds = MusicToolInput.array(input["sounds"], "sounds", 64);

      if (revision !== null) {
        return revision;
      }

      if (sounds !== null) {
        return sounds;
      }

      for (const [index, entry] of (input["sounds"] as unknown[]).entries()) {
        const problem = SetSoundInput.problem(entry, `sounds[${index}]`);

        if (problem !== null) {
          return problem;
        }
      }

      return null;
    },
  });

  private static aliased(input: Record<string, unknown>): Record<string, unknown>
  {
    const sounds = input["sounds"];

    if (!Array.isArray(sounds)) {
      return input;
    }

    return {
      ...input,
      sounds: sounds.map((entry: unknown) => {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
          return entry;
        }

        const { sound, ...rest } = entry as Record<string, unknown>;

        return typeof sound === "string" && rest["preset"] === undefined ? { ...rest, preset: sound } : entry;
      }),
    };
  }

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...SetSoundTool.definition,
      handle: async (raw) => {
        const input = SetSoundTool.aliased(raw);
        const validation = SetSoundTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const parsed = ScoreParser.parse({ text: snapshot.score });
        const requested = input["sounds"] as Array<Record<string, unknown>>;
        const skipped: string[] = [];

        const entries = requested.filter((entry) => {
          const missingRole = NewTrackRoles.problem(parsed, [entry]);

          if (missingRole !== null) {
            skipped.push(`track ${String(entry["track"])}: ${missingRole.replace(" Nothing was applied.", "")}`);
          }

          return missingRole === null;
        });

        if (entries.length === 0) {
          return { ok: false, error: `${skipped.join("; ")}. Nothing was applied.` };
        }

        const created = NewTrackRoles.create(parsed, entries, context.contentLibrary());
        const score = created.score;
        const project = context.project();
        const plugins = context.plugins === undefined || project === null ? { batch: null, handled: new Set<string>() } : await context.plugins.forSetSound(score, project, entries);

        if ("error" in plugins) {
          return { ok: false, error: plugins.error };
        }

        const gear = await GearToolCommands.of(context, score, entries);

        await AgentSoundEffects.placeAll(context, entries.map((entry) => entry["preset"]));

        const commands: ScoreCommand[] = [...created.commands, ...(plugins.batch?.commands ?? []), ...gear.commands];
        const replaced: string[] = [];

        for (const entry of entries) {
          const track = String(entry["track"]);
          const preset = typeof entry["preset"] === "string" ? entry["preset"] : null;
          const patch = entry["patch"] as Record<string, unknown> | undefined;

          if (preset !== null && plugins.handled.has(preset)) {
            // Captured above with its own macros.
          } else if (preset !== null) {
            const known = SoundPresetCatalog.available(context.contentLibrary()).some((item) => item.id === preset) || SetSoundTool.projectSound(preset, context);

            if (!known) {
              const suggestions = SoundPresetCatalog.search(preset, context.contentLibrary()).slice(0, 5).map((item) => item.id);

              skipped.push(`track ${track}: unknown or unavailable preset \`${preset}\`; call find_sounds.${suggestions.length === 0 ? "" : ` Close matches: ${suggestions.join(", ")}.`}`);
              continue;
            }

            commands.push({ kind: "setTrack", track, sound: preset });
          } else if (patch !== undefined) {
            const name = String(patch["name"]);
            const recipe = String(patch["recipe"]);
            const parsed = SoundRecipeCompiler.compile(recipe);

            if (!parsed.ok) {
              skipped.push(`track ${track}: patch \`${name}\` is invalid: ${parsed.error}`);
              continue;
            }

            const usedBy = [...score.tracks, ...score.layers]
              .filter((entry) => entry.sound === `patch/${name}`)
              .map((entry) => entry.name);

            if (usedBy.some((user) => user !== track) && patch["replace"] !== true) {
              skipped.push(`track ${track}: patch \`${name}\` is already used by ${usedBy.join(", ")}; pass replace: true to overwrite it.`);
              continue;
            }

            if (usedBy.length > 0) {
              replaced.push(`${name} (${usedBy.join(", ")})`);
            }

            commands.push({ kind: "setPatch", name, text: recipe });
            commands.push({ kind: "setTrack", track, sound: `patch/${name}` });
          }

          commands.push(...MacroCommands.of(track, entry));
        }

        const summary = replaced.length === 0 ? "set_sound" : `set_sound; replaced patch ${replaced.join("; ")}`;

        const batch = plugins.batch;
        const expression = SetSoundExpressions.plan(entries, { score, project, batch });

        skipped.push(...expression.rejected);

        if (commands.length === 0 && batch === null && expression.expressions.length === 0 && skipped.length > 0) {
          return { ok: false, error: `${[...skipped, ...gear.rejected].join("; ")}. Nothing was applied.` };
        }

        const expressionEdit = SetSoundExpressions.edit(expression.expressions);
        const expressionDetails = SetSoundExpressions.details(expression.expressions);

        if (batch === null) {
          const edit = expression.expressions.length === 0 ? {} : { projectEdit: expressionEdit, details: expressionDetails };

          return context.apply(String(input["revision"]), commands, summary, { keepValid: true, rejected: [...skipped, ...gear.rejected], ...edit });
        }

        if (context.plugins?.isCurrent(batch) !== true) {
          return { ok: false, error: "The project changed while the plugin sounds were captured; nothing was applied." };
        }

        return context.apply(String(input["revision"]), commands, summary, {
          projectEdit: (current) => expressionEdit(batch.projectEdit(current)),
          rejected: [...skipped, ...gear.rejected],
          details: {
            ...expressionDetails,
            pluginSounds: batch.assigned,
            ...(batch.tuned.length === 0 ? {} : { pluginParams: batch.tuned }),
            guidance: PluginSoundGuidance.of(batch.assigned),
          },
        });
      },
    };
  }

  private static projectSound(reference: string, context: MusicToolContext): boolean
  {
    if (!reference.startsWith("sfx/")) {
      return false;
    }

    const raw = reference.slice("sfx/".length);
    const variant = SfxVariantReferenceParser.parse(raw);

    return context.soundTexts().has(variant?.name ?? raw);
  }
}
