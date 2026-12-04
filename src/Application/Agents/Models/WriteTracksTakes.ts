import { TakeNames } from "@/Application/Projects/Takes/Models/TakeNames";
import { TAKE_STEMS } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export class WriteTracksTakes
{
  private static readonly ROLES: Readonly<Record<string, string>> = { vocals: "lead", drums: "drums", bass: "bass", other: "keys", original: "keys" };

  static commands(
    score: Score,
    project: ProjectFile | null,
    entries: readonly Record<string, unknown>[],
  ): { readonly commands: ScoreCommand[]; readonly tracks: ReadonlyMap<string, ScoreCommand>; readonly rejected: ReadonlyMap<string, string> }
  {
    const commands: ScoreCommand[] = [];
    const tracks = new Map<string, ScoreCommand>();
    const rejected = new Map<string, string>();
    const declared = { takes: [...score.takes] };
    const taken = new Set(score.takes.map((take) => take.name));

    for (const entry of entries.filter((candidate) => typeof candidate["take"] === "string")) {
      const id = String(entry["id"]);
      const file = project === null ? undefined : WorkspaceFiles.resolve(project, String(entry["take"]));
      const stem = typeof entry["stem"] === "string" ? entry["stem"] : "vocals";

      if (file === undefined || !WorkspaceFiles.isAudio(file)) {
        rejected.set(id, `track ${id}: \`${String(entry["take"])}\` is not an audio file of the project (give its id, e.g. f3, or its name)`);
        continue;
      }

      if (!TAKE_STEMS.includes(stem)) {
        rejected.set(id, `track ${id}: stem \`${stem}\` is not one of ${TAKE_STEMS.join(", ")}`);
        continue;
      }

      const { name, command } = TakeNames.declare(declared, file, taken);

      if (command !== null && command.kind === "setTake") {
        commands.push(command);
        declared.takes.push({ name, file: file.id, label: command.label, line: 0 });
      }

      const role = typeof entry["role"] === "string" ? entry["role"] : (WriteTracksTakes.ROLES[stem] ?? "lead");

      tracks.set(id, { kind: "setTrack", track: id, role, take: { take: name, stem } });
    }

    return { commands, tracks, rejected };
  }
}
