import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { ScoreClipAddressParser } from "@/Domain/Transactions/Models/ScoreClipAddressParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { PluginArticulationGuard } from "../../Models/PluginArticulationGuard";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class EditTrackTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "edit_track",
    description:
      "Targeted clip edits by address: replace kind/ref/pattern/params (transpose, vel, humanize live here), remove a clip, or freeze generated material into explicit notes. Addresses use track@section[#occurrence][/variant]; remove_tracks deletes or clears whole tracks. An edit that cannot apply is left out and listed under notApplied; the others apply.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      edits: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["address"],
          properties: {
            address: { type: "string", description: "e.g. `lead@A#2`, `lead@B/calm`, `drums/intense@A`." },
            set: {
              type: "object",
              additionalProperties: false,
              properties: {
                kind: { type: "string", enum: ["chord", "line", "melody", "arp", "drums", "notes", "abc", "ref", "audio", "scratch"] },
                ref: { type: "string" },
                pattern: { type: "string" },
                params: { type: "object" },
              },
            },
            remove: { type: "boolean", description: "Remove the clip at the address." },
            freeze: { type: "boolean", description: "Expand generators into explicit notes at the address." },
          },
        },
      },
    }, ["edits"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });
      const edits = MusicToolInput.array(input["edits"], "edits", 256);

      if (revision !== null) {
        return revision;
      }

      if (edits !== null) {
        return edits;
      }

      for (const [index, entry] of (input["edits"] as unknown[]).entries()) {
        const item = `edits[${index}]`;
        const recordProblem = MusicToolInput.record(entry, item);

        if (recordProblem !== null) {
          return recordProblem;
        }

        const edit = entry as Record<string, unknown>;
        const problem = MusicToolInput.address(edit["address"], `${item}.address`);

        if (problem !== null) {
          return EditTrackTool.withWholeTrackHint(edit["address"], problem);
        }

        const actions = [edit["set"] !== undefined, edit["remove"] === true, edit["freeze"] === true].filter(Boolean).length;

        if (actions !== 1) {
          return `${item} must set exactly one of set, remove or freeze`;
        }

        if (edit["set"] !== undefined) {
          const setRecord = MusicToolInput.record(edit["set"], `${item}.set`);

          if (setRecord !== null) {
            return setRecord;
          }

          const set = edit["set"] as Record<string, unknown>;

          const setProblem = MusicToolInput.oneOf(set, "kind", `${item}.set.kind`, ["chord", "line", "melody", "arp", "drums", "notes", "abc", "ref", "audio", "scratch"])
            ?? MusicToolInput.string(set, "ref", `${item}.set.ref`, { max: 128 })
            ?? MusicToolInput.string(set, "pattern", `${item}.set.pattern`, { max: 4_096 });

          if (setProblem !== null) {
            return setProblem;
          }

          if (set["params"] !== undefined) {
            const paramsProblem = MusicToolInput.params(set, "params", `${item}.set.params`);

            if (paramsProblem !== null) {
              return paramsProblem;
            }
          }
        }
      }

      return null;
    },
  });

  static bind(context: MusicToolContext): NoDawBoundTool
  {
    return {
      ...EditTrackTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = EditTrackTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const commands: ScoreCommand[] = [];

        for (const entry of input["edits"] as Array<Record<string, unknown>>) {
          const address = ScoreClipAddressParser.parse(String(entry["address"]))!;

          if (entry["remove"] === true) {
            commands.push({ kind: "removeClip", address });

            continue;
          }

          if (entry["freeze"] === true) {
            commands.push({ kind: "freezeClip", address });

            continue;
          }

          const patch = entry["set"] as Record<string, unknown>;

          commands.push({
            kind: "setClip",
            address,
            patch: {
              ...(typeof patch["kind"] === "string" ? { kind: patch["kind"] as never } : {}),
              ...(typeof patch["ref"] === "string" ? { ref: patch["ref"] } : {}),
              ...(typeof patch["pattern"] === "string" ? { pattern: patch["pattern"] } : {}),
              ...(typeof patch["params"] === "object" && patch["params"] !== null ? { params: patch["params"] as Record<string, string | number | boolean> } : {}),
            },
          });
        }

        const snapshot = context.snapshot();
        const guarded = snapshot.ok ? PluginArticulationGuard.filter(ScoreParseMemo.parse(snapshot.score), context.project()?.pluginSounds ?? [], commands) : { commands, rejected: [] };

        return context.apply(String(input["revision"]), guarded.commands, "edit_track", { keepValid: true, rejected: guarded.rejected });
      }),
    };
  }

  private static withWholeTrackHint(address: unknown, problem: string): string
  {
    const wholeTrack = typeof address === "string" && !address.includes("@");

    return wholeTrack ? `${problem}; delete or clear a whole track with remove_tracks` : problem;
  }
}
