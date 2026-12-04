import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import { MACRO_NAME_SCHEMA, MACRO_TARGET_SCHEMA } from "../../Config/MacroTargetSchema";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { MacroCommands } from "../../Models/MacroCommands";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class AddControlsTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "add_controls",
    description: "Declare user-facing controls (macros) on tracks, or remove them. Every track the agent writes should declare controls.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      controls: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["track", "name", "target"],
          properties: {
            track: { type: "string" },
            name: MACRO_NAME_SCHEMA,
            target: MACRO_TARGET_SCHEMA,
            range: { type: "string", description: "e.g. 0.2..0.9." },
            curve: { type: "string", enum: ["lin", "exp", "log"] },
            default: { type: "string" },
          },
        },
      },
      remove: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["track", "name"],
          properties: {
            track: { type: "string" },
            name: { type: "string" },
          },
        },
      },
    }),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      if (input["controls"] === undefined && input["remove"] === undefined) {
        return "add_controls needs controls or remove entries";
      }

      const onlyRemoving = Array.isArray(input["controls"]) && input["controls"].length === 0 && input["remove"] !== undefined;

      if (input["controls"] !== undefined && !onlyRemoving) {
        const controls = MusicToolInput.array(input["controls"], "controls", 64);

        if (controls !== null) {
          return controls;
        }

        for (const [index, entry] of (input["controls"] as unknown[]).entries()) {
          const item = `controls[${index}]`;
          const recordProblem = MusicToolInput.record(entry, item);

          if (recordProblem !== null) {
            return recordProblem;
          }

          const control = entry as Record<string, unknown>;

          const problem = MusicToolInput.string(control, "track", `${item}.track`, { required: true, max: 64 })
            ?? MusicToolInput.string(control, "name", `${item}.name`, { required: true, max: 64 })
            ?? MusicToolInput.string(control, "target", `${item}.target`, { required: true, max: 64 })
            ?? MusicToolInput.string(control, "range", `${item}.range`, { max: 32 })
            ?? MusicToolInput.string(control, "default", `${item}.default`, { max: 32 })
            ?? MusicToolInput.oneOf(control, "curve", `${item}.curve`, ["lin", "exp", "log"]);

          if (problem !== null) {
            return problem;
          }
        }
      }

      if (input["remove"] !== undefined) {
        const remove = MusicToolInput.array(input["remove"], "remove", 64);

        if (remove !== null) {
          return remove;
        }

        for (const [index, entry] of (input["remove"] as unknown[]).entries()) {
          const item = `remove[${index}]`;
          const recordProblem = MusicToolInput.record(entry, item);

          if (recordProblem !== null) {
            return recordProblem;
          }

          const control = entry as Record<string, unknown>;

          const problem = MusicToolInput.string(control, "track", `${item}.track`, { required: true, max: 64 })
            ?? MusicToolInput.string(control, "name", `${item}.name`, { required: true, max: 64 });

          if (problem !== null) {
            return problem;
          }
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...AddControlsTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = AddControlsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const commands: ScoreCommand[] = [];

        if (Array.isArray(input["controls"])) {
          for (const control of input["controls"] as Array<Record<string, unknown>>) {
            commands.push(MacroCommands.one(String(control["track"]), control));
          }
        }

        if (Array.isArray(input["remove"])) {
          for (const control of input["remove"] as Array<Record<string, unknown>>) {
            commands.push({ kind: "removeMacro", track: String(control["track"]), name: String(control["name"]) });
          }
        }

        const screened = context.plugins?.screen(context, commands) ?? { commands, rejected: [] };

        return context.apply(String(input["revision"]), screened.commands, "add_controls", { keepValid: true, rejected: screened.rejected });
      }),
    };
  }
}
