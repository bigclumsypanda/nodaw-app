import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { AgentToolValidation } from "../AgentToolValidation";
import { MusicToolInput } from "./MusicToolInput";

export class RemoveTracksTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "remove_tracks",
    description: "Delete tracks or layers with their clips, controls and mix, or clear a track's clips (all of them or one section's) and keep its sound. One call is one atomic Undo step.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      revision: { type: "string", description: "Optional: the score revision you read (get_song); a write against an older one is refused. Omitted: the current score." },
      tracks: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["id"],
          properties: {
            id: { type: "string", description: "Track or layer id, e.g. `lead` or `drums/intense`." },
            clear: { type: "boolean", description: "Keep the track and remove only its clips." },
            section: { type: "string", description: "With clear: only this section's clips (template, occurrences and variants)." },
          },
        },
      },
    }, ["tracks"]),
    validateFields: (input) => {
      const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

      if (revision !== null) {
        return revision;
      }

      const tracks = MusicToolInput.array(input["tracks"], "tracks", 64);

      if (tracks !== null) {
        return tracks;
      }

      for (const [index, entry] of (input["tracks"] as unknown[]).entries()) {
        const problem = RemoveTracksTool.entryProblem(entry, `tracks[${index}]`);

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
      ...RemoveTracksTool.definition,
      handle: AgentToolValidation.syncHandler((input) => {
        const validation = RemoveTracksTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const snapshot = context.snapshot();

        if (!snapshot.ok) {
          return { ok: false, error: snapshot.error };
        }

        const score = ScoreParser.parse({ text: snapshot.score });
        const commands: ScoreCommand[] = [];

        for (const entry of input["tracks"] as Array<Record<string, unknown>>) {
          const command = RemoveTracksTool.commandFor(score, entry);

          if (typeof command === "string") {
            return { ok: false, error: `${command} Nothing was applied.` };
          }

          commands.push(command);
        }

        return context.apply(String(input["revision"]), RemoveTracksTool.withoutRedundant(score, commands), "remove_tracks", { unchangedHint: "those tracks have no clips to clear" });
      }),
    };
  }

  private static entryProblem(entry: unknown, item: string): string | null
  {
    const recordProblem = MusicToolInput.record(entry, item);

    if (recordProblem !== null) {
      return recordProblem;
    }

    const track = entry as Record<string, unknown>;

    const problem = MusicToolInput.string(track, "id", `${item}.id`, { required: true, max: 64 })
      ?? MusicToolInput.string(track, "section", `${item}.section`, { max: 64 });

    if (problem !== null) {
      return problem;
    }

    if (track["clear"] !== undefined && typeof track["clear"] !== "boolean") {
      return `${item}.clear must be a boolean`;
    }

    const sectionWithoutClear = track["section"] !== undefined && track["clear"] !== true;

    return sectionWithoutClear ? `${item}.section needs clear: true (a whole track cannot be deleted from one section)` : null;
  }

  private static withoutRedundant(score: Score, commands: readonly ScoreCommand[]): readonly ScoreCommand[]
  {
    const deleted = new Set<string>();

    for (const command of commands) {
      if (command.kind !== "removeTrack") {
        continue;
      }

      deleted.add(command.track);

      for (const layer of score.layers.filter((candidate) => candidate.parent === command.track)) {
        deleted.add(layer.name);
      }
    }

    const seen = new Set<string>();

    return commands.filter((command) => {
      const key = JSON.stringify(command);
      const target = RemoveTracksTool.targetOf(command);
      const covered = command.kind !== "removeTrack" && deleted.has(target);

      if (covered || seen.has(key)) {
        return false;
      }

      seen.add(key);

      return true;
    });
  }

  private static targetOf(command: ScoreCommand): string
  {
    switch (command.kind) {
      case "removeTrack":
      case "clearClips":
        return command.track;

      case "removeLayer":
        return command.name;

      default:
        return "";
    }
  }

  private static commandFor(score: Score, entry: Record<string, unknown>): ScoreCommand | string
  {
    const id = String(entry["id"]);
    const isTrack = score.tracks.some((track) => track.name === id);
    const isLayer = score.layers.some((layer) => layer.name === id);

    if (!isTrack && !isLayer) {
      return `Unknown track \`${id}\`; get_song lists the tracks and layers.`;
    }

    if (entry["clear"] === true) {
      return { kind: "clearClips", track: id, section: typeof entry["section"] === "string" ? entry["section"] : null };
    }

    return isTrack ? { kind: "removeTrack", track: id } : { kind: "removeLayer", name: id };
  }
}
