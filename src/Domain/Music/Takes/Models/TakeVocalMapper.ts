import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeVocalMap } from "../Interfaces/TakeVocalMap";
import type { TakeSongBarSpan } from "../Types/TakeSongBarSpan";
import type { TakeSpan } from "../Types/TakeSpan";
import type { TakeVocalPlacement } from "../Types/TakeVocalPlacement";
import type { TakeVocalStretch } from "../Types/TakeVocalStretch";
import { TakeBeatMap } from "./TakeBeatMap";
import { TakeEnergyMeter } from "./TakeEnergyMeter";
import { TakeIntensity } from "./TakeIntensity";

export class TakeVocalMapper
{
  static map(input: { readonly analysis: TakeAnalysis; readonly placements: readonly TakeVocalPlacement[]; readonly bars: readonly TakeSongBarSpan[] }): TakeVocalMap
  {
    const meter = new TakeEnergyMeter(input.analysis);
    const bars: TakeVocalStretch[] = [];

    for (const bar of input.bars) {
      const stretch = TakeVocalMapper.stretch(input.analysis, meter, input.placements, [bar], bar.section, bar.bar, bar.bar);

      if (stretch !== null) {
        bars.push(stretch);
      }
    }

    const labels = [...new Set(bars.map((bar) => bar.label))];

    const sections = labels.flatMap((label) => {
      const own = input.bars.filter((bar) => bar.section === label);
      const stretch = TakeVocalMapper.stretch(input.analysis, meter, input.placements, own, label, own[0]?.bar ?? 0, own.at(-1)?.bar ?? 0);

      return stretch === null ? [] : [{ ...stretch, sungBars: bars.filter((bar) => bar.label === label && bar.sungBars > 0).length }];
    });

    const covered = new Set(bars.map((bar) => bar.from));
    const gaps = input.bars.filter((bar) => labels.includes(bar.section) && !covered.has(bar.bar)).map((bar) => ({ bar: bar.bar, label: bar.section }));

    return { bars, sections, gaps, units: meter.intensityUnits() };
  }

  private static stretch(
    analysis: TakeAnalysis,
    meter: TakeEnergyMeter,
    placements: readonly TakeVocalPlacement[],
    spans: readonly TakeSpan[],
    label: string,
    from: number,
    to: number,
  ): TakeVocalStretch | null
  {
    const length = spans.reduce((sum, span) => sum + (span.end - span.start), 0);
    const pieces = spans.flatMap((span) => placements.flatMap((placement) => TakeVocalMapper.piece(placement, span)));
    const covered = pieces.reduce((sum, piece) => sum + (piece.song.end - piece.song.start), 0);

    if (pieces.length === 0 || covered <= 0 || length <= 0) {
      return null;
    }

    const main = pieces.reduce((best, piece) => (piece.song.end - piece.song.start > best.song.end - best.song.start ? piece : best)).placement;
    const energy = meter.measure(pieces.map((piece) => piece.take));
    const share = covered / length;
    const sung = energy.sung * share;

    const points = pieces.flatMap((piece) =>
      meter.sungBeats([piece.take]).map((beat) => {
        const start = TakeBeatMap.along(piece.placement.sourceBeats, piece.placement.targetBeats, beat.start);

        return {
          pitch: beat.pitch,
          shift: piece.placement.semitones,
          time: start,
          weight: TakeBeatMap.along(piece.placement.sourceBeats, piece.placement.targetBeats, beat.end) - start,
          held: beat.voiced >= 0.5,
        };
      })
    );

    const sungRegister = energy.register === null ? null : TakeEnergyMeter.registerOf(points);
    const register = energy.register === null ? null : TakeEnergyMeter.registerOf(points.map((point) => ({ ...point, pitch: point.pitch + point.shift })));
    const singer = meter.singerMedian();
    const height = sungRegister === null || singer === null ? null : Math.round((sungRegister.median - singer) * 10) / 10;
    const score = TakeIntensity.score({ mixDb: energy.mixDb, vocalDb: energy.vocalDb, height }, meter.intensityUnits());

    return {
      label,
      from,
      to,
      energy: { ...energy, sung: Math.round(sung * 100) / 100, register, height, score, tier: TakeIntensity.tier(score) },
      covered: Math.round(share * 100) / 100,
      sungBars: sung >= TAKE_SKETCH.vocalBar ? 1 : 0,
      key: main.key,
      source: {
        bars: TakeVocalMapper.takeBars(analysis, pieces.map((piece) => piece.take)),
        speed: Math.round((pieces.reduce((sum, piece) => sum + piece.take.end - piece.take.start, 0) / covered) * 100) / 100,
        semitones: [...new Set(pieces.map((piece) => piece.placement.semitones))],
      },
    };
  }

  private static takeBars(analysis: TakeAnalysis, spans: readonly TakeSpan[]): [number, number][]
  {
    const barOf = (time: number): number => Math.max(0, analysis.bars.findIndex((bar) => time < bar.end));
    const ranges = [...spans].sort((left, right) => left.start - right.start).map((span) => [barOf(span.start) + 1, barOf(span.end - 1e-3) + 1] as [number, number]);
    const joined: [number, number][] = [];

    for (const range of ranges) {
      const last = joined.at(-1);

      if (last !== undefined && range[0] <= last[1] + 1) {
        last[1] = Math.max(last[1], range[1]);
      } else {
        joined.push([...range]);
      }
    }

    return joined;
  }

  private static piece(placement: TakeVocalPlacement, span: TakeSpan): { readonly placement: TakeVocalPlacement; readonly song: TakeSpan; readonly take: TakeSpan }[]
  {
    const first = placement.targetBeats[0];
    const last = placement.targetBeats.at(-1);

    if (first === undefined || last === undefined) {
      return [];
    }

    const start = Math.max(span.start, first);
    const end = Math.min(span.end, last);

    if (end <= start) {
      return [];
    }

    return [{
      placement,
      song: { start, end },
      take: { start: TakeBeatMap.along(placement.targetBeats, placement.sourceBeats, start), end: TakeBeatMap.along(placement.targetBeats, placement.sourceBeats, end) },
    }];
  }
}
