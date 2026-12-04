import type { TakeVocalMap } from "../Interfaces/TakeVocalMap";
import type { TakeVocalStretch } from "../Types/TakeVocalStretch";
import { TakeEnergyWriter } from "./TakeEnergyWriter";

export class TakeVocalMapWriter
{
  static readonly MAX_BARS = 256;

  static view(map: TakeVocalMap, barOf: (seconds: number) => number): { readonly sections: readonly string[]; readonly bars: readonly string[] }
  {
    const lines = [
      ...map.bars.map((stretch) => ({ bar: stretch.from, text: TakeVocalMapWriter.bar(stretch, map) })),
      ...map.gaps.map((gap) => ({ bar: gap.bar, text: `bar ${gap.bar} (${gap.label}): no clip plays the take here` })),
    ].sort((left, right) => left.bar - right.bar);

    return {
      sections: map.sections.map((stretch) => TakeVocalMapWriter.section(stretch, map, barOf)),
      bars: lines.slice(0, TakeVocalMapWriter.MAX_BARS).map((line) => line.text),
    };
  }

  private static section(stretch: TakeVocalStretch, map: TakeVocalMap, barOf: (seconds: number) => number): string
  {
    const { energy } = stretch;
    const bars = stretch.to - stretch.from + 1;

    const parts = [
      `${stretch.label} (bars ${stretch.from}–${stretch.to}) ${TakeEnergyWriter.tier(energy, map.units)}`,
      energy.vocalDb === null ? TakeEnergyWriter.voice(energy) : `${TakeEnergyWriter.voice(energy)}, sung ${stretch.sungBars}/${bars} bars`,
      energy.register === null ? null : TakeEnergyWriter.register(energy.register, stretch.key, barOf),
      energy.mixDb === null ? null : `the take's own band ${TakeEnergyWriter.decibels(energy.mixDb)} dB`,
      TakeVocalMapWriter.source(stretch),
      stretch.covered < 0.95 ? `clips cover ${Math.round(stretch.covered * 100)} % of its time${TakeVocalMapWriter.uncovered(map, stretch)}` : null,
    ];

    return parts.filter((part) => part !== null).join(" · ");
  }

  private static bar(stretch: TakeVocalStretch, map: TakeVocalMap): string
  {
    const { energy } = stretch;
    const register = energy.register;

    const pitch = register === null ? null : `${TakeEnergyWriter.pitch(register.median, stretch.key)} (highest held ${TakeEnergyWriter.pitch(register.peak.pitch, stretch.key)})`;

    const parts = [
      `bar ${stretch.from} (${stretch.label}): ${TakeEnergyWriter.tier(energy, map.units)}`,
      TakeEnergyWriter.voice(energy),
      pitch ?? (energy.vocalDb === null ? null : "no steady pitch"),
      energy.vocalDb === null || energy.sung >= 0.99 ? null : `sung ${Math.round(energy.sung * 100)} % of the bar`,
      TakeVocalMapWriter.source(stretch),
    ];

    return parts.filter((part) => part !== null).join(" · ");
  }

  private static uncovered(map: TakeVocalMap, stretch: TakeVocalStretch): string
  {
    const bars = map.gaps.filter((gap) => gap.label === stretch.label).map((gap) => gap.bar);
    const ranges: [number, number][] = [];

    for (const bar of bars) {
      const last = ranges.at(-1);

      if (last !== undefined && bar === last[1] + 1) {
        last[1] = bar;
      } else {
        ranges.push([bar, bar]);
      }
    }

    return ranges.length === 0 ? "" : ` (no clip in bar${bars.length === 1 ? "" : "s"} ${ranges.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(", ")})`;
  }

  private static source(stretch: TakeVocalStretch): string
  {
    const { bars, speed, semitones } = stretch.source;
    const range = bars.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(", ");
    const shift = semitones.map((value) => (value === 0 ? "±0" : `${value > 0 ? "+" : "−"}${Math.abs(value)}`)).join("/");

    return `from take bar${bars.length === 1 && bars[0]?.[0] === bars[0]?.[1] ? "" : "s"} ${range} at ${speed.toFixed(2)}× its speed, ${shift} st`;
  }
}
