import type { PerformedAudioClip, PerformedSection } from "../../Expansion/Types/PerformedTypes";
import type { ClipLine, FormEntry, Score } from "../../Score/Types/ScoreAst";

export class AudioClipPlacement
{
  static of(clip: ClipLine, entry: FormEntry, context: {
    readonly startTick: number;
    readonly barTicks: number;
    readonly tempo: number;
    readonly meterNum: number;
    readonly meterDen: number;
    readonly keyTonic: string;
    readonly keyMode: string;
    readonly following: readonly PerformedSection[];
  }): PerformedAudioClip
  {
    return { track: clip.track, section: entry.section, occurrence: entry.occurrence, variant: entry.variant, bars: entry.bars, params: clip.params, line: clip.line, ...context };
  }

  static endTick(score: Score, index: number, startTick: number, clip: ClipLine): number
  {
    const bars = clip.params["bars"];
    const asIs = clip.params["from"] === undefined;

    if (typeof bars !== "number" && asIs) {
      return Infinity;
    }

    const at = typeof clip.params["at"] === "number" ? clip.params["at"] : 1;
    let left = (typeof bars === "number" ? bars : 1) + at - 1;
    let tick = startTick;

    for (const entry of score.form.slice(index)) {
      const section = score.sections.find((candidate) => candidate.name === entry.section);
      const barTicks = Math.round((section?.meterNum ?? score.header.meterNum) * (4 / (section?.meterDen ?? score.header.meterDen)) * 960);
      const played = Math.min(left, entry.bars);

      tick += played * barTicks;
      left -= played;

      if (left <= 0) {
        break;
      }
    }

    return tick;
  }

  static following(score: Score, index: number): PerformedSection[]
  {
    return score.form.slice(index + 1).map((entry) => {
      const section = score.sections.find((candidate) => candidate.name === entry.section);

      return {
        section: entry.section,
        bars: entry.bars,
        tempo: section?.tempo ?? score.header.tempo,
        meterNum: section?.meterNum ?? score.header.meterNum,
        meterDen: section?.meterDen ?? score.header.meterDen,
      };
    });
  }
}
