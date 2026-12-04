import { SCORE_TAKE_NAME_PATTERN } from "@/Domain/Music/Score/Config/ScorePatterns";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export class TakeNames
{
  static declare(score: Pick<Score, "takes">, file: WorkspaceFile, taken: Set<string> = new Set(score.takes.map((take) => take.name))): { readonly name: string; readonly command: ScoreCommand | null }
  {
    const declared = score.takes.find((take) => take.file === file.id);

    if (declared !== undefined) {
      return { name: declared.name, command: null };
    }

    const name = TakeNames.unique(file, taken);

    taken.add(name);

    return { name, command: { kind: "setTake", name, file: file.id, label: file.name.replace(/["#]/gu, "").slice(0, 128) } };
  }

  private static unique(file: WorkspaceFile, taken: ReadonlySet<string>): string
  {
    const cleaned = WorkspaceFiles.stem(file.name).replace(/[^A-Za-z0-9_-]+/gu, "-").replace(/^[^A-Za-z]+/u, "").slice(0, 28);
    const base = SCORE_TAKE_NAME_PATTERN.test(cleaned) ? cleaned : `take-${file.id}`;
    let name = base;

    for (let index = 2; taken.has(name); index += 1) {
      name = `${base}-${index}`;
    }

    return name;
  }
}
