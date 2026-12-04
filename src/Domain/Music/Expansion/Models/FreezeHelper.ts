import type { FreezeGroup, FreezeInput, FreezeNote } from "../../Expansion/Interfaces/FreezeInput";
import { MidiPitch } from "../../Theory/Models/MidiPitch";

export class FreezeHelper
{
  private static readonly PITCH_PARAMS = ["oct", "transpose", "range"] as const;

  static freeze(input: FreezeInput): string
  {
    const addr = `${input.section}${input.occurrence === null ? "" : `#${input.occurrence}`}${input.variant === null ? "" : `/${input.variant}`}`;
    const body = FreezeHelper.serialize(input.events, input.barTicks);

    return `# from: ${input.provenance}\n${input.track} ${addr} notes performed "${body}"\n`;
  }

  static serialize(notes: ReadonlyArray<FreezeNote>, barTicks: number): string
  {
    const sorted = [...notes].sort((a, b) => a.onsetTick - b.onsetTick || a.midi - b.midi);
    const groups = FreezeHelper.group(sorted);
    const tokens: string[] = [];
    const tickBar = Math.max(1, barTicks);
    let bar = 0;

    for (const group of groups) {
      while (bar < Math.floor(group.onsetTick / tickBar)) {
        tokens.push("|");
        bar += 1;
      }

      const pitches = group.midis.map((midi) => FreezeHelper.absoluteName(midi)).join("+");
      const artic = [group.articulation, group.technique].map((word) => (word === null ? "" : `:${word}`)).join("");

      // Uppercase spelling: a lowercase `c3` would read as chord tone c3 on replay.
      tokens.push(`${pitches}@${FreezeHelper.fractionOf(group.onsetTick)}:${FreezeHelper.fractionOf(group.durationTicks)}:v${group.velocity}${artic}`);
    }

    return tokens.join(" ");
  }

  private static group(notes: ReadonlyArray<FreezeNote>): FreezeGroup[]
  {
    const groups: FreezeGroup[] = [];

    for (const note of notes) {
      const last = groups[groups.length - 1];

      if (
        last !== undefined
        && last.onsetTick === note.onsetTick
        && last.durationTicks === note.durationTicks
        && last.velocity === note.velocity
        && last.articulation === note.articulation
        && last.technique === (note.technique ?? null)
      ) {
        last.midis.push(note.midi);
        continue;
      }

      groups.push({ onsetTick: note.onsetTick, durationTicks: note.durationTicks, velocity: note.velocity, articulation: note.articulation, technique: note.technique ?? null, midis: [note.midi] });
    }

    return groups;
  }

  static performedParams(params: Readonly<Record<string, string | number | boolean>>): Record<string, string | number | boolean>
  {
    const kept = { ...params };

    for (const name of FreezeHelper.PITCH_PARAMS) {
      delete kept[name];
    }

    return kept;
  }

  static provenance(input: { readonly kind: string; readonly refTarget: string | null; readonly pattern: string | null; readonly seed: number; readonly gen: number }): string
  {
    const ref = input.refTarget === null ? "" : ` @${input.refTarget}`;

    return `${input.kind}${ref} ${input.pattern ?? ""} seed=${input.seed} gen=${input.gen}`.replace(/\s+/gu, " ").trim();
  }

  private static absoluteName(midi: number): string
  {
    const lower = MidiPitch.toAbsolute(midi);

    return `${lower.slice(0, 1).toUpperCase()}${lower.slice(1)}`;
  }

  private static fractionOf(ticks: number): string
  {
    const whole = 3840;
    let num = Math.max(0, Math.round(ticks));
    let den = whole;
    const gcd = FreezeHelper.gcd(num, den);
    num = Math.floor(num / gcd);
    den = Math.floor(den / gcd);

    if (den === 1) {
      return `${num}`;
    }

    return `${num}/${den}`;
  }

  private static gcd(a: number, b: number): number
  {
    let x = Math.abs(a);
    let y = Math.abs(b);

    while (y !== 0) {
      const rest = x % y;
      x = y;
      y = rest;
    }

    return Math.max(1, x);
  }
}
