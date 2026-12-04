import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export class ProjectReferenceAssets
{
  static referencedBy(project: ProjectFile): ReadonlySet<string>
  {
    const assets = project.songs.flatMap((song) => {
      const score = ScoreParseMemo.parse(song.score);

      return [...score.references.flatMap((reference) => (reference.asset === null ? [] : [reference.asset])), ...score.gear.map((gear) => gear.asset), ...ProjectReferenceAssets.scratched(score)];
    });

    return new Set(assets);
  }

  private static scratched(score: Score): string[]
  {
    return score.clips.flatMap((clip) => {
      const sample = clip.kind === "scratch" ? clip.params["sample"] : undefined;

      return typeof sample === "string" && sample.startsWith("asset:") ? [sample.slice("asset:".length)] : [];
    });
  }
}
