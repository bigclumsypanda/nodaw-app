import type { PerformedSection } from "../../Expansion/Types/PerformedTypes";
import type { TakeClipInput } from "../Interfaces/TakeClipInput";
import type { TakeSongBar } from "../Types/TakeSongBar";

export class TakeClipTimeline
{
  static bars(
    input: Pick<TakeClipInput, "section" | "following">,
    at: number,
    limit: number,
    meters: ((index: number) => readonly string[]) | null,
  ): { readonly bars: TakeSongBar[]; readonly stop: string | null }
  {
    const bars: TakeSongBar[] = [];
    let start = 0;

    for (const section of TakeClipTimeline.sections(input, at)) {
      const meter = `${section.meterNum}/${section.meterDen}`;
      const seconds = (section.meterNum * (4 / section.meterDen) * 60) / section.tempo;

      for (let bar = 0; bar < section.bars; bar += 1) {
        if (bars.length === limit) {
          return { bars, stop: null };
        }

        if (meters !== null && !meters(bars.length).includes(meter)) {
          return { bars, stop: `the ${section.section} is in ${meter}` };
        }

        bars.push({ start, seconds, tempo: section.tempo, meter });
        start += seconds;
      }
    }

    return { bars, stop: bars.length < limit ? "the song ends" : null };
  }

  static seconds(input: Pick<TakeClipInput, "section" | "following">, at: number): number
  {
    return TakeClipTimeline.sections(input, at).reduce((sum, section) => sum + (section.bars * section.meterNum * (4 / section.meterDen) * 60) / section.tempo, 0);
  }

  private static sections(input: Pick<TakeClipInput, "section" | "following">, at: number): PerformedSection[]
  {
    const { section } = input;

    return [{ section: "section", bars: Math.max(0, section.bars - at + 1), tempo: section.tempo, meterNum: section.meterNum, meterDen: section.meterDen }, ...input.following];
  }
}
