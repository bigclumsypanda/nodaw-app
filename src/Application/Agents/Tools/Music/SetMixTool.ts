import { AUTOMIX_PROFILES } from "@/Application/Audio/Config/AutoMixConfig";
import { REVERB_SPACES } from "@/Application/Audio/Config/ReverbSpacesConfig";
import { MIX_INTENT_NAMES } from "@/Domain/Transactions/Config/MixIntents";
import { MixIntentResolver } from "@/Domain/Transactions/Models/MixIntentResolver";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class SetMixTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "set_mix",
    description:
      `Set mixer values for tracks (level, pan, space, room, brightness, drive, width, punch, duck, echo, texture, filter, lowcut, gate, crush, stutter, stutter.rate, stutter.mode, auto, auto<decision>) and the master (target, loudness, reverb, room, reverb.lowcut, reverb.highcut, room.reverb, room.room, room.lowcut, room.highcut, automix, profile, tone, glue, width, mono, clip). The automatic mix measures every track and trims it to its role target; level is dB relative to the role default (0) and stays an offset on top of that trim, auto="off" keeps one track on the static chain, autotrim|autocomp|autohpf|autocuts|autotilt|autopan="off" switches one decision off, master automix="off" switches it off and profile=${
        Object.keys(AUTOMIX_PROFILES).join("|")
      } picks the genre balance and the master's tonal target. The automatic master measures the mix: tone="off" keeps the static master EQ, glue="clean"|"tape"|"console" colors the glue, width=0..2 scales the stereo side, mono=<Hz>|"off" makes the low end mono (default 120), clip="off" drops the soft clip before the limiter; loudness=<dB> replaces the automatic loudness gain (the limiter keeps the peak, so a high value mostly squashes); leave it unset: the automatic master already brings the whole song to the target. brightness tilts the channel tone: a synth's filter where the sound has one, a channel EQ elsewhere. punch shapes attack transients — use it on drums and other percussive tracks; sustained pads barely change. echo is a tempo-synced ping-pong delay (dotted eighths). texture blends a granular cloud of the part under it (ambient shimmer, smeared pads). Sound shaping: filter is a channel low-pass (0 open .. 1 dark), lowcut a high-pass (0 off .. 1 thin), gate a noise gate (0..1 deeper threshold: hiss between notes, drum bleed), crush bit and sample-rate reduction (lo-fi, glitch), stutter a tempo-synced gate or beat repeat (stutter.rate 1/4|1/8|1/8T|1/16|1/16T|1/32, stutter.mode gate|repeat); move any of them over time with automate. space sends to the long reverb tail, room to a short room ambience next to it (drums, acoustic instruments, a band in one room); the room bus exists only while a track sends to it, master room.reverb=<space> picks its space (default room-small), room.room=0..1 scales its decay and room.lowcut=/room.highcut= filter its return. master reverb=<space> picks the FX bus reverb space (${
        Object.keys(REVERB_SPACES).join(", ")
      }); room=0..1 scales its decay (0.5 as designed), reverb.lowcut=/reverb.highcut= move the return filters in Hz (0 = off). Semantic intents: ${MIX_INTENT_NAMES.join(", ")}. Values ramp.`,
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      mix: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["track"],
          properties: {
            track: { type: "string" },
            params: {
              type: "object",
              description:
                'e.g. {level:-6, pan:0.2, space:0.35, room:0.3, brightness:0.6, drive:0.2, width:0.3, punch:0.4, duck:0, echo:0.3, texture:0.4, filter:0.3, lowcut:0.2, gate:0.5, crush:0.4, stutter:0.8, "stutter.rate":"1/16"}. punch is for percussive tracks.',
            },
            intents: { type: "array", items: { type: "string" }, description: `Semantic moves (${MIX_INTENT_NAMES.join(", ")}); applied before params, which win on conflicts.` },
          },
        },
      },
      master: { type: "object", description: 'Master params, e.g. {target:"streaming", profile:"pop"}; an empty value ("") removes one.' },
    }),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      if (input["mix"] === undefined && input["master"] === undefined) {
        return "set_mix needs mix entries or master params";
      }

      if (input["mix"] !== undefined) {
        const mix = MusicToolInput.array(input["mix"], "mix", 64);

        if (mix !== null) {
          return mix;
        }

        for (const [index, entry] of (input["mix"] as unknown[]).entries()) {
          const item = `mix[${index}]`;
          const recordProblem = MusicToolInput.record(entry, item);

          if (recordProblem !== null) {
            return recordProblem;
          }

          const mixEntry = entry as Record<string, unknown>;
          const problem = MusicToolInput.string(mixEntry, "track", `${item}.track`, { required: true, max: 64 });

          if (problem !== null) {
            return problem;
          }

          if (mixEntry["params"] !== undefined) {
            const paramsProblem = MusicToolInput.params(mixEntry, "params", `${item}.params`);

            if (paramsProblem !== null) {
              return paramsProblem;
            }
          }

          const intents = mixEntry["intents"];

          if (intents !== undefined) {
            const arrayProblem = MusicToolInput.array(intents, `${item}.intents`, 5);

            if (arrayProblem !== null) {
              return arrayProblem;
            }

            const words = intents as unknown[];

            for (const [wordIndex, word] of words.entries()) {
              if (typeof word !== "string" || MixIntentResolver.deltas([word]) === null) {
                return `${item}.intents[${wordIndex}] must be one of: ${MIX_INTENT_NAMES.join(", ")}`;
              }
            }
          }

          if (mixEntry["params"] === undefined && intents === undefined) {
            return `${item} needs params or intents`;
          }
        }
      }

      if (input["master"] !== undefined) {
        const masterRecord = MusicToolInput.record(input["master"], "master");

        if (masterRecord !== null) {
          return masterRecord;
        }

        for (const [key, value] of Object.entries(input["master"] as Record<string, unknown>)) {
          if (typeof value !== "string" && typeof value !== "number") {
            return `master.${key} must be a string or number`;
          }

          if (typeof value === "string" && value.length > 256) {
            return `master.${key} must be at most 256 characters`;
          }
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...SetMixTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = SetMixTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const commands: ScoreCommand[] = [];
        const applied: { readonly track: string; readonly params?: Record<string, string | number>; readonly intents?: readonly string[] }[] = [];
        const masterParams: Record<string, string> = {};

        if (Array.isArray(input["mix"])) {
          for (const entry of input["mix"] as Array<Record<string, unknown>>) {
            const track = String(entry["track"]);
            const intents = Array.isArray(entry["intents"]) ? entry["intents"] as string[] : [];

            if (intents.length > 0) {
              const deltas = MixIntentResolver.deltas(intents);

              if (deltas !== null) {
                commands.push({ kind: "adjustMix", track, deltas });
              }
            }

            const params: Record<string, string | number> = {};

            if (typeof entry["params"] === "object" && entry["params"] !== null) {
              for (const [key, value] of Object.entries(entry["params"] as Record<string, unknown>)) {
                if (typeof value === "string" || typeof value === "number") {
                  params[key] = value;
                }
              }

              commands.push({ kind: "setMix", track, params });
            }

            applied.push({
              track,
              ...(Object.keys(params).length === 0 ? {} : { params }),
              ...(intents.length === 0 ? {} : { intents }),
            });
          }
        }

        if (typeof input["master"] === "object" && input["master"] !== null) {
          for (const [key, value] of Object.entries(input["master"] as Record<string, unknown>)) {
            masterParams[key] = String(value);
          }

          commands.push({ kind: "setMaster", params: masterParams });
        }

        const details: Record<string, unknown> = {
          ...(applied.length === 0 ? {} : { mix: applied }),
          ...(Object.keys(masterParams).length === 0 ? {} : { master: masterParams }),
        };

        return context.apply(String(input["revision"]), commands, "set_mix", { details, keepValid: true });
      }),
    };
  }
}
