import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreTrackDuplicator } from "@/Domain/Transactions/Models/ScoreTrackDuplicator";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class DuplicateTracksTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "duplicate_tracks",
    description:
      "Copy tracks with their sound, layers, clips, controls, mix, effects and automation under new names, each right after its original — a start for a doubled part, an alternative sound or a variation you then edit. One call is one atomic Undo step.",
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      tracks: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id"],
          properties: {
            id: { type: "string", description: "Track id to copy, e.g. `lead`." },
            as: { type: "string", description: "Id of the copy, e.g. `lead-double`; default `<id>-2` (the next free number)." },
          },
        },
      },
    }, ["tracks"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      const tracks = MusicToolInput.array(input["tracks"], "tracks", 32);

      if (tracks !== null) {
        return tracks;
      }

      for (const [index, entry] of (input["tracks"] as unknown[]).entries()) {
        const item = `tracks[${index}]`;

        const problem = MusicToolInput.record(entry, item)
          ?? MusicToolInput.string(entry as Record<string, unknown>, "id", `${item}.id`, { required: true, max: 64 })
          ?? MusicToolInput.string(entry as Record<string, unknown>, "as", `${item}.as`, { max: 64 });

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
      ...DuplicateTracksTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = DuplicateTracksTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const commands = DuplicateTracksTool.commands(ScoreParser.parse({ text: snapshot.score }), input["tracks"] as Array<Record<string, unknown>>);

        if (typeof commands === "string") {
          return { ok: false, error: `${commands} Nothing was applied.` };
        }

        const copies = commands.map((command) => `${command.track} → ${command.as}`).join(", ");

        return context.apply(String(input["revision"]), commands, `duplicate_tracks ${copies}`, { details: { copies: commands.map(({ track, as }) => ({ track, copy: as })) } });
      }),
    };
  }

  private static commands(score: Score, entries: ReadonlyArray<Record<string, unknown>>): Array<Extract<ScoreCommand, { kind: "duplicateTrack" }>> | string
  {
    const commands: Array<Extract<ScoreCommand, { kind: "duplicateTrack" }>> = [];
    let current = score;

    for (const entry of entries) {
      const track = String(entry["id"]);
      const copy = typeof entry["as"] === "string" ? entry["as"] : ScoreTrackDuplicator.copyName(current, track);
      const result = ScoreTrackDuplicator.duplicate(current, track, copy);

      if (result.error !== undefined) {
        return result.error;
      }

      current = result.score;
      commands.push({ kind: "duplicateTrack", track, as: copy });
    }

    return commands;
  }
}
