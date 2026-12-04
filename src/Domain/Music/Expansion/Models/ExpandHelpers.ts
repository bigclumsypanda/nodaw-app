import { DeterministicRandom } from "../../Expansion/Models/DeterministicRandom";
import type { BarHarmony, ExpansionBudget, StepPitch } from "../../Expansion/Types/ClipExpansion";
import type { EventSource } from "../../Expansion/Types/PerformedTypes";
import { DegreeResolver } from "../../Theory/Models/DegreeResolver";
import { MidiPitch } from "../../Theory/Models/MidiPitch";

export class ExpandHelpers
{
  static numParam(params: Readonly<Record<string, string | number | boolean>>, key: string, fallback: number): number
  {
    const value = params[key];

    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === "string") {
      const num = Number(value);

      if (Number.isFinite(num)) {
        return num;
      }
    }

    return fallback;
  }

  static strParam(params: Readonly<Record<string, string | number | boolean>>, key: string, fallback: string): string
  {
    const value = params[key];

    if (typeof value === "string") {
      return value;
    }

    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }

    return fallback;
  }

  static boolParam(params: Readonly<Record<string, string | number | boolean>>, key: string, fallback: boolean): boolean
  {
    const value = params[key];

    if (typeof value === "boolean") {
      return value;
    }

    if (value === "true" || value === "1") {
      return true;
    }

    if (value === "false" || value === "0") {
      return false;
    }

    return fallback;
  }

  static makeSource(track: string, section: string, occurrence: number, variant: string | null, clipLine: number, stepIndex: number): EventSource
  {
    return { track, section, occurrence, variant, clipLine, stepIndex };
  }

  static spendBudget(budget: ExpansionBudget, count: number): boolean
  {
    budget.remaining -= count;

    return budget.remaining <= 0;
  }

  static baseVelocity(params: Readonly<Record<string, string | number | boolean>>): number
  {
    const vel = ExpandHelpers.numParam(params, "vel", 80);

    if (vel > 0 && vel <= 1) {
      return Math.round(vel * 127);
    }

    return Math.max(1, Math.min(127, Math.round(vel)));
  }

  static writtenVelocity(params: Readonly<Record<string, string | number | boolean>>, accent: boolean, explicit: number | null): number
  {
    const velocity = (explicit ?? ExpandHelpers.baseVelocity(params)) + (accent ? 12 : 0);

    return Math.max(1, Math.min(127, velocity));
  }

  static swingOffset(offsetInBarTicks: number, barTicks: number, meterNum: number, swing: number, frozen: boolean): number
  {
    if (frozen || swing === 0 || barTicks <= 0) {
      return 0;
    }

    const eighths = Math.max(1, meterNum * 2);
    const index = Math.round((offsetInBarTicks / barTicks) * eighths);

    if (index % 2 === 0) {
      return 0;
    }

    return Math.round(swing * (barTicks / eighths));
  }

  static chanceKeep(key: string, chance: boolean, density: number): boolean
  {
    if (!chance) {
      return true;
    }

    return DeterministicRandom.valueForKey(`${key}:?`) < density;
  }

  static fillNamespace(namespace: string, fillEvery: number | null, bar: number): string
  {
    const fill = fillEvery !== null && (bar + 1) % fillEvery === 0 ? ":fill" : "";

    return `${namespace}${fill}`;
  }

  static densityOf(params: Readonly<Record<string, string | number | boolean>>): number
  {
    const density = ExpandHelpers.numParam(params, "density", 0.5);

    return Math.max(0, Math.min(1, density));
  }

  static shiftPitch(params: Readonly<Record<string, string | number | boolean>>, midi: number): number
  {
    const transpose = Math.round(ExpandHelpers.numParam(params, "transpose", 0));
    const oct = Math.round(ExpandHelpers.numParam(params, "oct", 0));
    let out = midi + transpose + oct * 12;
    const range = ExpandHelpers.strParam(params, "range", "");

    if (range !== "") {
      const bounds = ExpandHelpers.parseRange(range);

      if (bounds !== null) {
        while (out < bounds[0]) {
          out += 12;
        }

        while (out > bounds[1]) {
          out -= 12;
        }
      }
    }

    return Math.max(0, Math.min(127, out));
  }

  static resolveStepPitch(token: string, harmony: BarHarmony, tonicPc: number, mode: string, degreesMajor: boolean): StepPitch
  {
    const ref = DegreeResolver.parseToken(token);

    if (ref === null && token.includes(":")) {
      return {
        ok: false,
        message: `Token \`${token}\` carries a duration; durations belong to \`notes\`.`,
        hint: 'Write the clip as `notes "a4:1/2 g4:1/4"`, or keep `melody`/`line` with one pitch per step and let `-` hold (`5 - 3 .`).',
      };
    }

    if (ref === null) {
      return {
        ok: false,
        message: `Token \`${token}\` is not a pitch in any space.`,
        hint: "Use mode degrees (`1…7`), chord tones (`c1…cN`) or absolute notes (`D4`, `C3`); rhythm-only tokens are `.` and `-`.",
      };
    }

    if (ref.space === "absolute") {
      return { ok: true, midi: ref.midi };
    }

    if (ref.space === "degree") {
      const resolved = DegreeResolver.resolveDegree(ref, tonicPc, mode, degreesMajor);

      if (!resolved.ok) {
        return { ok: false, message: resolved.message, hint: resolved.hint };
      }

      return { ok: true, midi: resolved.midi };
    }

    if (harmony.noChord || harmony.composition === null) {
      return { ok: false, message: `Chord tone \`${token}\` has no chord under it (bar plays \`${harmony.symbol}\`).`, hint: "Use absolute notes or mode degrees on `NC` bars, or change the chord." };
    }

    const resolved = DegreeResolver.resolveChordTone(ref, harmony.composition);

    if (!resolved.ok) {
      return { ok: false, message: resolved.message, hint: resolved.hint };
    }

    return { ok: true, midi: resolved.midi };
  }

  private static parseRange(range: string): [number, number] | null
  {
    const parts = range.split("..");

    if (parts.length !== 2) {
      return null;
    }

    const lo = MidiPitch.fromAbsolute((parts[0] ?? "").trim());
    const hi = MidiPitch.fromAbsolute((parts[1] ?? "").trim());

    if (lo === null || hi === null || lo >= hi) {
      return null;
    }

    return [lo, hi];
  }
}
