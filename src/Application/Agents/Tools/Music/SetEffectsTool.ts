import { FX_CHAIN_PRESETS } from "@/Application/Audio/Config/FxChainPresetsConfig";
import { FxChainPresets } from "@/Application/Audio/Models/FxChainPresets";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { FX_EQ_SHAPES, FX_KINDS } from "@/Domain/Music/Score/Config/FxKinds";
import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { PluginSlotRequest } from "../../Interfaces/PluginSlotRequest";
import { FxSlotItems } from "../../Models/FxSlotItems";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class SetEffectsTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "set_effects",
    description:
      `Give a track (or layer) its own insert effect chain, in order, after its instrument and before the automatic mix: eq (bands {hz, gain, q?, shape: bell|lowshelf|highshelf|lowcut|highcut}, params hp, lp in Hz), comp (thr -60..0 dB, ratio 1..20, att ms, rel ms, knee, makeup dB, mix; sidechain: a track to key from), sat (drive 0..24 dB, tone -1..1, mix), transient (attack, sustain -1..1, out dB), chorus (voices, rate Hz, depth ms, spread, mix), tremolo (rate, depth, spread), delay (note 1/4, 1/8., 1/8t…, or params.ms; fb, mix, damp, pingpong), reverb (space as in master reverb; room, mix, pre ms, lowcut, highcut), limit (ceiling, rel), width (width 0..2, mono Hz), aw (algorithm, e.g. totape9, params 0..1), tapestop (at: song bars where the track slows to a stop, "8.3" = bar 8 beat 3; params beats 0.25..16 its length, curve 0.25..4), plugin (preset: an effect preset or \`plugin-library/<id>\` sound from find_sounds source=plugin, captured into the project; or sound: \`<alias>/<sound>\` already in it; params set the plugin's own parameters by id or exact name, a number in its range or its own words like "-18 dB", "4:1", "On" — find_sounds details with effect {track, slot} lists them, main controls first; the result says what the plugin read back and lists its main controls). Start from a preset (${
        Object.keys(FX_CHAIN_PRESETS).join(", ")
      }) and tune it: an effect of a kind the preset has replaces that slot, others follow it. Give every part you write its chain (write_tracks names the presets made for each new part), and use it when the user asks for a treatment or listen shows what the mix knobs cannot fix (an eq cut where a part masks another); keep chains short (2-4 effects), then listen. A chain's own compressor, low cut or shelves replace the automatic mix's for that track. track may also be a mix bus (bus:drums, bus:music, bus:fx, bus:room) or master (before the master's loudness and limiter); plugin effects work there too, no sidechain. mode append adds to the existing chain; remove:true deletes it. One call is one Undo step.`,
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      chains: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["track"],
          properties: {
            track: { type: "string", description: "A track or layer, a bus (`bus:drums`) or `master`." },
            preset: { type: "string", enum: Object.keys(FX_CHAIN_PRESETS) },
            mode: { type: "string", enum: ["replace", "append"], description: "replace (default) writes the whole chain; append adds after the existing effects." },
            remove: { type: "boolean" },
            effects: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["kind"],
                properties: {
                  kind: { type: "string", enum: Object.keys(FX_KINDS) },
                  name: { type: "string", description: "Optional slot name, e.g. glue." },
                  off: { type: "boolean", description: "Bypassed: kept in the chain, silent." },
                  params: { type: "object", description: 'Numbers; a plugin also takes its own words ("-18 dB") by parameter id or name.' },
                  preset: { type: "string", description: "plugin: an effect preset id or a library sound from find_sounds source=plugin (`plugin/<plugin>/<preset>`, `plugin-library/<id>`)." },
                  bands: {
                    type: "array",
                    items: {
                      type: "object",
                      additionalProperties: false,
                      required: ["hz"],
                      properties: { hz: { type: "number" }, gain: { type: "number" }, q: { type: "number" }, shape: { type: "string", enum: [...FX_EQ_SHAPES] } },
                    },
                  },
                  note: { type: "string", description: "delay: 1/2, 1/4, 1/4., 1/4t, 1/8, 1/8., 1/8t, 1/16, 1/16., 1/16t" },
                  space: { type: "string", description: "reverb: a space name" },
                  algorithm: { type: "string", description: "aw: an Airwindows algorithm" },
                  sound: { type: "string", description: "plugin: `<alias>/<sound>`" },
                  pingpong: { type: "boolean" },
                  sidechain: { type: "string", description: "comp: the track that keys it" },
                  at: { type: "array", items: { type: "string" }, description: 'tapestop: song positions, bar[.beat] counted through the whole form, e.g. ["8.3", "16"]' },
                },
              },
            },
          },
        },
      },
    }, ["chains"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      const chains = MusicToolInput.array(input["chains"], "chains", 64);

      if (chains !== null) {
        return chains;
      }

      for (const [index, entry] of (input["chains"] as unknown[]).entries()) {
        const problem = SetEffectsTool.chainProblem(entry, `chains[${index}]`);

        if (problem !== null) {
          return problem;
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...SetEffectsTool.definition,
      handle: async (input) => {
        const validation = SetEffectsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();
        const score = snapshot.ok ? ScoreParseMemo.parse(snapshot.score) : null;
        const chains = input["chains"] as Array<Record<string, unknown>>;
        const requests = SetEffectsTool.pluginRequests(chains);
        const project = context.project();

        if (requests.length > 0 && (context.plugins === undefined || project === null || score === null)) {
          return { ok: false, error: "Plugin effects need the plugin host and an open project; nothing was applied." };
        }

        const batch = requests.length === 0 || context.plugins === undefined || project === null || score === null ? null : await context.plugins.forEffects(score, project, requests);
        const existing = new Map<string, readonly FxSlotDef[]>((score?.effects ?? []).map((chain) => [chain.target, chain.slots]));
        const requested = new Set(requests.map((request) => request.key));

        const pluginArg = (key: string): string | null | undefined => (batch === null || !requested.has(key) ? undefined : (batch.args.get(key) ?? null));

        const commands: ScoreCommand[] = chains.map((chain, index) => {
          const command = SetEffectsTool.command(chain, existing, (effect) => pluginArg(`${index}:${effect}`));

          existing.set(String(chain["track"]), command.kind === "setEffects" ? command.slots : []);

          return command;
        });

        if (batch === null) {
          return context.apply(String(input["revision"]), commands, "set_effects", { keepValid: true });
        }

        if (context.plugins?.isCurrent(batch) !== true) {
          return { ok: false, error: "The project changed while the plugin effects were captured; nothing was applied." };
        }

        return context.apply(String(input["revision"]), [...batch.commands, ...commands], "set_effects", {
          keepValid: true,
          projectEdit: batch.projectEdit,
          rejected: batch.refused,
          details: { pluginEffects: batch.reports },
        });
      },
    };
  }

  private static pluginRequests(chains: ReadonlyArray<Record<string, unknown>>): PluginSlotRequest[]
  {
    return chains.flatMap((chain, index) => {
      const effects = chain["remove"] === true ? [] : ((chain["effects"] as Array<Record<string, unknown>> | undefined) ?? []);

      return effects.flatMap((effect, at) => {
        const preset = typeof effect["preset"] === "string" ? effect["preset"] : null;
        const params = (effect["params"] as Record<string, unknown> | undefined) ?? {};

        if (effect["kind"] !== "plugin" || (preset === null && Object.keys(params).length === 0)) {
          return [];
        }

        return [{ key: `${index}:${at}`, target: String(chain["track"]), sound: typeof effect["sound"] === "string" ? effect["sound"] : null, preset, params }];
      });
    });
  }

  private static command(chain: Record<string, unknown>, existing: ReadonlyMap<string, readonly FxSlotDef[]>, pluginArg: (effect: number) => string | null | undefined): ScoreCommand
  {
    const track = String(chain["track"]);

    if (chain["remove"] === true) {
      return { kind: "removeEffects", target: track };
    }

    const preset = typeof chain["preset"] === "string" ? FxChainPresets.slots(chain["preset"]) : [];

    const written = ((chain["effects"] as Array<Record<string, unknown>> | undefined) ?? []).flatMap((effect, at) => {
      const arg = effect["kind"] === "plugin" ? pluginArg(at) : undefined;

      if (arg === null) {
        return [];
      }

      const slot = FxSlotItems.slot(effect);

      return [arg === undefined ? slot : { ...slot, arg }];
    });

    const before = chain["mode"] === "append" ? (existing.get(track) ?? []) : [];

    return { kind: "setEffects", target: track, slots: [...before, ...FxSlotItems.tuned(preset, written)] };
  }

  private static chainProblem(entry: unknown, item: string): string | null
  {
    const record = MusicToolInput.record(entry, item);

    if (record !== null) {
      return record;
    }

    const chain = entry as Record<string, unknown>;
    const track = MusicToolInput.string(chain, "track", `${item}.track`, { required: true, max: 64 });

    if (track !== null || chain["remove"] === true) {
      return track;
    }

    if (chain["preset"] !== undefined && (typeof chain["preset"] !== "string" || FX_CHAIN_PRESETS[chain["preset"]] === undefined)) {
      return `${item}.preset must be one of: ${Object.keys(FX_CHAIN_PRESETS).join(", ")}`;
    }

    if (chain["effects"] !== undefined) {
      const effects = MusicToolInput.array(chain["effects"], `${item}.effects`, 12);

      if (effects !== null) {
        return effects;
      }
    }

    const empty = chain["preset"] === undefined && ((chain["effects"] as unknown[] | undefined) ?? []).length === 0;

    return empty ? `${item} needs a preset, effects or remove:true` : null;
  }
}
