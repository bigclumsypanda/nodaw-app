import type { TakeClipAssetSource } from "@/Application/Audio/Interfaces/TakeClipAssetSource";
import type { TakeClipTake } from "@/Application/Audio/Interfaces/TakeClipTake";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";

import { TakeClipRequests } from "./TakeClipRequests";

export class TakeClipScore
{
  static sources(text: string): TakeClipAssetSource[]
  {
    const score = ScoreParser.parse({ text });

    return ExpansionEngine.expand(score).audio.flatMap((clip) => {
      const stem = score.tracks.find((track) => track.name === clip.track)?.take;
      const file = score.takes.find((take) => take.name === stem?.take)?.file;

      return stem === null || stem === undefined || file === undefined ? [] : [{ file, stem, clip }];
    });
  }

  static problems(text: string, take: (fileId: string) => TakeClipTake | null): ScoreDiagnostic[]
  {
    const score = ScoreParser.parse({ text });
    const hint = "Pick bars the take has (its card numbers them) in a section of the same meter.";

    if (score.takes.length === 0) {
      return [];
    }

    return ExpansionEngine.expand(score).audio.flatMap((clip) => {
      const stem = score.tracks.find((candidate) => candidate.name === clip.track)?.take ?? null;
      const declared = score.takes.find((candidate) => candidate.name === stem?.take);
      const plan = stem === null || declared === undefined ? null : TakeClipRequests.plan(take(declared.file), stem, clip);

      return plan === null || plan.ok ? [] : [{ line: clip.line, column: 1, code: "impossible-reference" as const, message: plan.reason, hint }];
    });
  }
}
