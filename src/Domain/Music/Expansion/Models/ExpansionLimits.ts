import { SCORE_LIMITS } from "../../Score/Config/ScoreLimits";
import type { Score, ScoreDiagnostic } from "../../Score/Types/ScoreAst";

export class ExpansionLimits
{
  static totals(score: Score): { bars: number; seconds: number }
  {
    let bars = 0;
    let seconds = 0;

    for (const entry of score.form) {
      const section = score.sections.find((s) => s.name === entry.section);
      const meterNum = section?.meterNum ?? score.header.meterNum;
      const meterDen = section?.meterDen ?? score.header.meterDen;
      const tempo = section?.tempo ?? score.header.tempo;
      const barTicks = Math.round(meterNum * (4 / meterDen) * 960);
      bars = Math.min(bars + entry.bars, Number.MAX_SAFE_INTEGER);
      seconds = Math.min(seconds + entry.bars * barTicks / 960 * (60 / Math.max(1, tempo)), Number.MAX_SAFE_INTEGER);
    }

    return { bars, seconds };
  }

  static refusal(score: Score): ScoreDiagnostic | null
  {
    const totals = ExpansionLimits.totals(score);

    if (totals.bars > SCORE_LIMITS.maxTotalBars) {
      return {
        line: 1,
        column: 1,
        code: "limit-exceeded",
        message: `Form spans ${totals.bars} bars (limit ${SCORE_LIMITS.maxTotalBars}).`,
        hint: "Shorten the `form` bar counts.",
      };
    }

    if (totals.seconds > SCORE_LIMITS.maxDurationSec) {
      return {
        line: 1,
        column: 1,
        code: "limit-exceeded",
        message: `Song is about ${Math.round(totals.seconds)}s (limit ${SCORE_LIMITS.maxDurationSec}s).`,
        hint: "Shorten the `form` bar counts.",
      };
    }

    return null;
  }

  static reportCapped(diagnostics: ScoreDiagnostic[], line: number, capped: boolean): boolean
  {
    if (!capped) {
      diagnostics.push({
        line,
        column: 1,
        code: "limit-exceeded",
        message: `Expansion exceeds ${SCORE_LIMITS.maxEvents} events.`,
        hint: "Shorten the form, thin out `*n` repeats or split the song.",
      });
    }

    return true;
  }
}
