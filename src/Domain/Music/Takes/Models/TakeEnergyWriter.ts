import { TAKE_ENERGY } from "../Config/TakeEnergyConfig";
import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeEnergyMap } from "../Interfaces/TakeEnergyMap";
import type { TakeEnergy } from "../Types/TakeEnergy";
import type { TakeEnergyText } from "../Types/TakeEnergyText";
import type { TakeIntensityUnits } from "../Types/TakeIntensityUnits";
import type { TakeRegister } from "../Types/TakeRegister";
import type { TakeSectionEnergy } from "../Types/TakeSectionEnergy";
import { TakeIntensity } from "./TakeIntensity";
import { TakePitchSpeller } from "./TakePitchSpeller";
import { TakeTextParts } from "./TakeTextParts";

export class TakeEnergyWriter
{
  static readonly LEVELS =
    "band = the take's mix, voice = its vocal stem, both in LUFS as recorded, in dB against the take's median bar (voice: its median sung bar); the tier (low < mid < high < peak, relative to this take) weighs the voice's level, how high it sits in the singer's range and the band, and the reason follows it";

  static write(map: TakeEnergyMap, key: { readonly tonic: number; readonly mode: string }, barOf: (time: number) => number): TakeEnergyText
  {
    const limit = TAKE_SKETCH.cardLineChars;

    const occurrences = [
      `Energy per section occurrence (${TakeEnergyWriter.LEVELS}; band onsets count the drum hits and notes of every stem, ${map.onsets} per beat in the take's median bar):`,
      ...map.sections.map((entry) => TakeTextParts.clip(`Energy: ${TakeEnergyWriter.section(entry, map.units, key, barOf)}`, limit)),
    ];

    const curves = TakeEnergyWriter.lines("Intensity per bar (its tier: ▁▂ low · ▃▄ mid · ▅▆ high · ▇█ peak)", map, (bar) => TakeIntensity.tierBlock(bar.score));
    const summary: string[] = [];

    if (map.voice !== null) {
      curves.push(
        ...TakeEnergyWriter.lines("Voice height per bar (▁ low … █ high in the singer's range; · no voice, ? sung but no steady pitch)", map, (bar) => TakeEnergyWriter.height(bar, map.units)),
      );

      summary.push(`Vocal: most of the singing ${TakeEnergyWriter.register(map.voice, key, barOf)} over the whole take (single pitches outside it are octave slips or bleed).`);
    }

    const tiers = new Map<string, string[]>();

    for (const entry of map.sections) {
      tiers.set(entry.section.name, [...(tiers.get(entry.section.name) ?? []), entry.energy.tier]);
    }

    const compact = `Energy per section (tiers low < mid < high < peak, relative to this take; each occurrence in form order): ${
      [...tiers].map(([name, list]) => `${name} ${list.join("/")}`).join(", ")
    }`;

    return { occurrences, curves, summary, compact };
  }

  static pitch(value: number, key: { readonly tonic: number; readonly mode: string }): string
  {
    const midi = Math.round(value);

    return `${TakePitchSpeller.noteName(midi, key.tonic, key.mode)}${Math.floor(midi / 12) - 1}`;
  }

  static register(register: TakeRegister, key: { readonly tonic: number; readonly mode: string }, barOf: (time: number) => number): string
  {
    const bar = barOf(register.peak.time);

    return `${TakeEnergyWriter.pitch(register.low, key)}–${TakeEnergyWriter.pitch(register.high, key)} (10th–90th percentile), median ${TakeEnergyWriter.pitch(register.median, key)}, highest held ${
      TakeEnergyWriter.pitch(register.peak.pitch, key)
    }${bar < 0 ? "" : ` in bar ${bar + 1}`}`;
  }

  static tier(energy: TakeEnergy, units: TakeIntensityUnits): string
  {
    const measures = [
      { value: energy.height, unit: units.pitch, up: "voice high in its range", down: "voice low in its range", text: (value: number) => `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(1)} st` },
      { value: energy.vocalDb, unit: units.vocal, up: "voice louder", down: "voice softer", text: (value: number) => `${TakeEnergyWriter.decibels(value)} dB` },
      { value: energy.mixDb, unit: units.mix, up: "band louder", down: "band quieter", text: (value: number) => `${TakeEnergyWriter.decibels(value)} dB` },
    ];

    const reasons = measures
      .filter((measure) => measure.value !== null && Math.abs(measure.value / measure.unit) >= TAKE_ENERGY.reasonUnits)
      .sort((left, right) => Math.abs((right.value ?? 0) / right.unit) - Math.abs((left.value ?? 0) / left.unit))
      .map((measure) => `${(measure.value ?? 0) > 0 ? measure.up : measure.down} (${measure.text(measure.value ?? 0)})`);

    if (energy.vocalDb === null) {
      return `${energy.tier} — no voice measured: the band alone (${energy.mixDb === null ? "unmeasured" : `${TakeEnergyWriter.decibels(energy.mixDb)} dB`})`;
    }

    return `${energy.tier} — ${reasons.length === 0 ? "close to the take's middle in level and height" : reasons.join(", ")}`;
  }

  static decibels(value: number): string
  {
    if (Math.abs(value) < 0.05) {
      return "±0";
    }

    return `${value > 0 ? "+" : "−"}${Math.abs(value).toFixed(1)}`;
  }

  static voice(energy: TakeEnergy): string
  {
    if (energy.vocalDb !== null) {
      return `voice ${TakeEnergyWriter.decibels(energy.vocalDb)} dB`;
    }

    return energy.sung > 0 ? `voice in ${Math.round(energy.sung * 100)} % of it, too little to measure` : "no voice";
  }

  private static section(entry: TakeSectionEnergy, units: TakeIntensityUnits, key: { readonly tonic: number; readonly mode: string }, barOf: (time: number) => number): string
  {
    const { section, energy } = entry;
    const parts = [`${TakeEnergyWriter.label(entry)} (${section.startBar}–${section.startBar + section.bars - 1}) ${TakeEnergyWriter.tier(energy, units)}`];

    parts.push(energy.mixDb === null ? "band unmeasured" : `band ${TakeEnergyWriter.decibels(energy.mixDb)} dB`);

    if (energy.vocalDb === null && energy.register === null) {
      parts.push(TakeEnergyWriter.voice(energy));
    } else {
      parts.push([TakeEnergyWriter.voice(energy), `sung ${entry.sungBars}/${section.bars} bars`].join(", "));

      if (energy.register !== null) {
        parts.push(TakeEnergyWriter.register(energy.register, key, barOf));
      }

      if (entry.notesPerBar !== null) {
        parts.push(`${entry.notesPerBar} sung notes per sung bar${entry.heldShare === null ? "" : `, ${Math.round(entry.heldShare * 100)} % of them held a beat or longer`}`);
      }
    }

    if (energy.onsets !== null) {
      parts.push(`band onsets ${energy.onsets}/beat`);
    }

    return parts.join(" · ");
  }

  private static label(entry: TakeSectionEnergy): string
  {
    return entry.occurrence === 1 ? entry.section.name : `${entry.section.name}#${entry.occurrence}`;
  }

  private static height(bar: TakeEnergy, units: TakeIntensityUnits): string
  {
    if (bar.height !== null) {
      return TakeIntensity.block(bar.height / units.pitch);
    }

    return bar.sung >= TAKE_SKETCH.vocalBar ? "?" : "·";
  }

  private static lines(title: string, map: TakeEnergyMap, block: (bar: TakeEnergy) => string): string[]
  {
    const lines: string[] = [];
    let groups: string[] = [];
    let count = 0;
    let first = 1;

    const flush = (last: number): void => {
      if (groups.length > 0) {
        lines.push(`${title}${map.bars.length > TAKE_ENERGY.curveLine ? `, bars ${first}–${last}` : ""}: ${groups.join(" | ")}`);
      }

      groups = [];
      count = 0;
    };

    for (const entry of map.sections) {
      const from = entry.section.startBar - 1;

      for (let start = from; start < from + entry.section.bars; start += TAKE_ENERGY.curveLine) {
        const length = Math.min(TAKE_ENERGY.curveLine, from + entry.section.bars - start);

        if (count > 0 && count + length > TAKE_ENERGY.curveLine) {
          flush(start);
        }

        if (count === 0) {
          first = start + 1;
        }

        groups.push(`${TakeEnergyWriter.label(entry)} ${start + 1} ${map.bars.slice(start, start + length).map(block).join("")}`);
        count += length;
      }
    }

    flush(map.bars.length);

    return lines;
  }
}
