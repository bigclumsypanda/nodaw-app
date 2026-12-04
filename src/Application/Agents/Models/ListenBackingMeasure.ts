import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { LISTEN_BACKING } from "../Config/ListenBackingConfig";
import type { BackingSection } from "../Types/BackingSection";
import { SectionBackingStems } from "./SectionBackingStems";
import { SongVocalMap } from "./SongVocalMap";

export class ListenBackingMeasure
{
  static async measure(input: {
    readonly score: Score;
    readonly performed: PerformedScore;
    readonly plan: RenderPlan;
    readonly framesAt: (tick: number) => number;
    readonly takes: TakeClipSources | null;
    readonly stems: StemMeasurementStore | undefined;
    readonly signal?: AbortSignal | undefined;
  }): Promise<ReadonlyMap<string, BackingSection> | null>
  {
    const { score, performed, plan, framesAt, stems } = input;
    const vocals = SongVocalMap.tracks(score).filter((track) => SongVocalMap.of({ score, performed, framesAt, track, takes: input.takes }) !== null);

    if (stems === undefined || vocals.length === 0 || input.signal?.aborted === true) {
      return null;
    }

    const bars = SongVocalMap.bars(performed, framesAt);
    const counts = new Map<string, number>();

    for (const bar of bars) {
      counts.set(bar.section, (counts.get(bar.section) ?? 0) + 1);
    }

    const sections = [...counts.keys()].map((label) => {
      const own = bars.filter((bar) => bar.section === label);

      return { label, start: own[0]?.start ?? 0, end: own.at(-1)?.end ?? 0 };
    });

    const items = SectionBackingStems.items(plan, new Set(vocals.map((track) => track.name)), sections);

    if (!(await ListenBackingMeasure.unlessAborted(stems.measure([...items.values()].flat(), LISTEN_BACKING.channel), input.signal))) {
      return null;
    }

    const measured = SectionBackingStems.read(items, counts, stems);

    return measured.size === sections.length ? measured : null;
  }

  private static unlessAborted(work: Promise<unknown>, signal: AbortSignal | undefined): Promise<boolean>
  {
    const done = work.then(() => true, () => false);

    if (signal === undefined) {
      return done;
    }

    return new Promise((resolve) => {
      const abort = (): void => resolve(false);

      signal.addEventListener("abort", abort, { once: true });

      void done.then((value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      });
    });
  }
}
