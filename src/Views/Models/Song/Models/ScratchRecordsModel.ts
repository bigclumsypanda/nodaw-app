import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { ScratchRecord } from "../Types/ScratchRecord";

export class ScratchRecordsModel
{
  static of(score: Score, track: string): ScratchRecord[]
  {
    const records = new Map<string, ScratchRecord>();

    for (const clip of score.clips.filter((candidate) => candidate.track === track && candidate.kind === "scratch")) {
      const sample = typeof clip.params["sample"] === "string" ? clip.params["sample"] : null;
      const stem = sample?.startsWith("take:") === true ? String(clip.params["stem"] ?? "vocals") : null;
      const from = clip.params["from"] === undefined ? "0" : String(clip.params["from"]);
      const record = { sample, stem, from };

      records.set(JSON.stringify(record), record);
    }

    return [...records.values()];
  }
}
