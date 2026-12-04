import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import { TakeClipRequests } from "@/Application/Audio/Models/TakeClipRequests";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score, TrackDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { TakeVocalMap } from "@/Domain/Music/Takes/Interfaces/TakeVocalMap";
import { TakeReading } from "@/Domain/Music/Takes/Models/TakeReading";
import { TakeVocalMapper } from "@/Domain/Music/Takes/Models/TakeVocalMapper";
import type { TakeSongBarSpan } from "@/Domain/Music/Takes/Types/TakeSongBarSpan";
import type { TakeVocalPlacement } from "@/Domain/Music/Takes/Types/TakeVocalPlacement";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

export class SongVocalMap
{
  private static readonly VOICED_STEMS: ReadonlySet<string> = new Set(["vocals", "original"]);

  static tracks(score: Score): readonly TrackDef[]
  {
    return score.tracks.filter((track) => track.take !== null && SongVocalMap.VOICED_STEMS.has(track.take.stem));
  }

  static of(input: {
    readonly score: Score;
    readonly performed: PerformedScore;
    readonly framesAt: (tick: number) => number;
    readonly track: TrackDef;
    readonly takes: TakeClipSources | null;
  }): { readonly map: TakeVocalMap; readonly barOf: (seconds: number) => number } | null
  {
    const { score, performed, framesAt, track } = input;
    const stem = track.take;

    if (stem === null || !SongVocalMap.VOICED_STEMS.has(stem.stem)) {
      return null;
    }

    const declared = score.takes.find((take) => take.name === stem.take);
    const take = declared === undefined ? null : (input.takes?.take(declared.file) ?? null);

    if (take === null || take.analysis === null) {
      return null;
    }

    const placements: TakeVocalPlacement[] = [];

    for (const clip of performed.audio.filter((entry) => entry.track === track.name && entry.params["mute"] !== "on" && entry.params["reverse"] !== "on")) {
      const plan = TakeClipRequests.plan(take, stem, clip);

      if (plan === null || !plan.ok) {
        continue;
      }

      const start = framesAt(clip.startTick) / PLAN_SAMPLE_RATE + plan.atSeconds;

      placements.push({
        sourceBeats: plan.sourceBeats,
        targetBeats: plan.targetBeats.map((target) => start + target),
        semitones: plan.semitones,
        key: { tonic: MidiPitch.tonicPc(clip.keyTonic) ?? 0, mode: clip.keyMode },
      });
    }

    if (placements.length === 0) {
      return null;
    }

    const bars = SongVocalMap.bars(performed, framesAt);
    const map = TakeVocalMapper.map({ analysis: TakeReading.of(take.analysis, take.metadata).analysis, placements, bars });

    return map.bars.length === 0 ? null : { map, barOf: (seconds) => bars.findIndex((bar) => bar.start <= seconds && seconds < bar.end) };
  }

  static bars(performed: Pick<PerformedScore, "markers" | "durationTicks">, framesAt: (tick: number) => number): TakeSongBarSpan[]
  {
    const out: TakeSongBarSpan[] = [];

    for (const [index, marker] of performed.markers.entries()) {
      const end = performed.markers[index + 1]?.startTick ?? performed.durationTicks;
      const barTicks = (end - marker.startTick) / Math.max(1, marker.bars);
      const label = `${marker.section}${marker.occurrence > 1 ? `#${marker.occurrence}` : ""}${marker.variant === null ? "" : `/${marker.variant}`}`;

      for (let bar = 0; bar < marker.bars; bar += 1) {
        out.push({
          bar: out.length + 1,
          section: label,
          start: framesAt(marker.startTick + bar * barTicks) / PLAN_SAMPLE_RATE,
          end: framesAt(marker.startTick + (bar + 1) * barTicks) / PLAN_SAMPLE_RATE,
        });
      }
    }

    return out;
  }
}
