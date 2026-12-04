import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { DefaultMixChain } from "./DefaultMixChain";

export class ExportLoudnessTarget
{
  static hasManualLoudness(score: Score): boolean
  {
    const declared = score.master["loudness"];
    const parsed = declared === undefined ? Number.NaN : Number.parseFloat(declared);

    // The compiler applies the override only for a finite value; a malformed declaration must not block calibration.
    return Number.isFinite(parsed);
  }

  static loudnessTargetLufs(score: Score, target: string | null): number | undefined
  {
    if (ExportLoudnessTarget.hasManualLoudness(score)) {
      return undefined;
    }

    return DefaultMixChain.preset(target).targetLufs;
  }
}
