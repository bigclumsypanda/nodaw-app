import { AUTOMATION_LIMITS, AUTOMATION_TARGET_NAMES } from "@/Domain/Music/Score/Config/AutomationTargets";
import { AutomationRanges } from "@/Domain/Music/Score/Models/AutomationRanges";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { AutomationPointDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class AutomateTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "automate",
    description:
      `Move a track's value over a section: fade-ins, filter sweeps into a chorus, pan moves, reverb swells, a stutter or crush build before a drop. Targets: level (dB relative to the track's mix level, -60..12; -60 is silence), pan (-1..1), space and room (sends, 0..1), filter (low-pass 0 open..1 dark), lowcut (high-pass 0 off..1 thin), gate, crush, stutter (0..1, like their set_mix values; the effect is put in at its neutral value when the track has none), and an effect of the track's set_effects chain as fx.<slot>.<param> — the slot by its name (comp@glue → fx.glue.thr) or its kind when the chain has one (fx.delay.mix): comp thr/ratio/mix, sat drive/mix, delay mix/fb, chorus mix/depth, tremolo depth, reverb mix, eq band<n>.gain/band<n>.hz, in the effect's own units; or one of the track's macros by name (0..1 through its range: a macro on mix.level, mix.pan, send.space, sound.cutoff of a synth, or an effect parameter). A bus (track "bus:drums", "bus:music", "bus:fx", "bus:room") or the master (track "master") takes level (dB on its fader), filter, lowcut and its own chain's fx.<slot>.<param>. A lane is either a ramp {from, to} over the whole section or points [{value, bar, beat?}] in time order (whole bar/beat, 1-based within the section; at:"end" is the section's last moment). Without occurrence it applies to every occurrence of the section (variants included); occurrence n is the n-th occurrence without a variant and replaces the section lane there. The value holds after the last point until the next lane. remove:true deletes lanes (target/section optional). Keep automation sparse: builds, transitions and fades. One call is one Undo step.`,
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      lanes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["track"],
          properties: {
            track: { type: "string" },
            target: {
              type: "string",
              description: `${
                AUTOMATION_TARGET_NAMES.join(", ")
              }, an effect parameter fx.<slot>.<param> (a plugin effect's own: fx.<alias>.param:<id>, values in the plugin's range), or a macro name of the track (0..1).`,
            },
            section: { type: "string" },
            occurrence: { type: "integer", minimum: 1 },
            from: { type: "number", description: "Ramp start at the section's first beat." },
            to: { type: "number", description: "Ramp end at the section's end." },
            points: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                required: ["value"],
                properties: {
                  value: { type: "number" },
                  bar: { type: "integer", minimum: 1 },
                  beat: { type: "integer", minimum: 1 },
                  at: { type: "string", enum: ["end"] },
                },
              },
            },
            shape: { type: "string", enum: ["linear", "exp"], description: "exp accelerates toward the target (default linear)." },
            remove: { type: "boolean", description: "Delete this track's lanes (optionally of one target and section)." },
          },
        },
      },
    }, ["lanes"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      const lanes = MusicToolInput.array(input["lanes"], "lanes", 64);

      if (lanes !== null) {
        return lanes;
      }

      for (const [index, entry] of (input["lanes"] as unknown[]).entries()) {
        const problem = AutomateTool.laneProblem(entry, `lanes[${index}]`);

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
      ...AutomateTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = AutomateTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const lanes: ScoreCommand[] = (input["lanes"] as Array<Record<string, unknown>>).map((lane) => AutomateTool.command(lane));
        const { commands, rejected } = context.plugins?.screen(context, lanes) ?? { commands: lanes, rejected: [] };

        return context.apply(String(input["revision"]), commands, "automate", { keepValid: true, rejected });
      }),
    };
  }

  private static command(lane: Record<string, unknown>): ScoreCommand
  {
    const track = String(lane["track"]);
    const target = typeof lane["target"] === "string" ? lane["target"] : null;
    const section = typeof lane["section"] === "string" ? lane["section"] : null;
    const occurrence = typeof lane["occurrence"] === "number" ? lane["occurrence"] : null;

    if (lane["remove"] === true) {
      return { kind: "removeAutomation", track, target, section, occurrence };
    }

    const shape = lane["shape"] === "linear" || lane["shape"] === "exp" ? lane["shape"] : null;

    return {
      kind: "setAutomation",
      lane: { track, target: target ?? "", section: section ?? "", occurrence, points: AutomateTool.points(lane), shape },
    };
  }

  private static points(lane: Record<string, unknown>): AutomationPointDef[]
  {
    if (typeof lane["from"] === "number" && typeof lane["to"] === "number") {
      return [{ bar: 1, beat: 1, value: lane["from"] }, { bar: null, beat: 1, value: lane["to"] }];
    }

    return (lane["points"] as Array<Record<string, unknown>>).map((point) => ({
      bar: point["at"] === "end" ? null : Number(point["bar"] ?? 1),
      beat: typeof point["beat"] === "number" ? point["beat"] : 1,
      value: Number(point["value"]),
    }));
  }

  private static laneProblem(entry: unknown, item: string): string | null
  {
    const record = MusicToolInput.record(entry, item);

    if (record !== null) {
      return record;
    }

    const lane = entry as Record<string, unknown>;
    const track = MusicToolInput.string(lane, "track", `${item}.track`, { required: true, max: 64 });

    if (track !== null) {
      return track;
    }

    if (lane["remove"] === true) {
      return null;
    }

    const target = lane["target"];
    const known = typeof target === "string" && (AUTOMATION_TARGET_NAMES.includes(target) || FxParamTarget.parse(target) !== null || AutomationRanges.isMacro(target));

    if (!known) {
      return `${item}.target must be one of: ${AUTOMATION_TARGET_NAMES.join(", ")}, an effect parameter fx.<slot>.<param> or a macro name of the track`;
    }

    if (typeof lane["section"] !== "string" || lane["section"] === "") {
      return `${item}.section names the section the lane moves over`;
    }

    const ramp = typeof lane["from"] === "number" && typeof lane["to"] === "number";
    const points = lane["points"];

    if (ramp === (points !== undefined)) {
      return `${item} needs either from and to, or points`;
    }

    if (!ramp) {
      const array = MusicToolInput.array(points, `${item}.points`, AUTOMATION_LIMITS.maxPointsPerLine);

      if (array !== null) {
        return array;
      }

      for (const [index, point] of (points as unknown[]).entries()) {
        const value = (point as Record<string, unknown> | null)?.["value"];

        if (typeof value !== "number" || !Number.isFinite(value)) {
          return `${item}.points[${index}].value must be a number`;
        }
      }
    }

    return null;
  }
}
