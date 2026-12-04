import type { MacroDef } from "../Types/ScoreAst";

export class MacroValueMath
{
  static normalize(macro: MacroDef): number
  {
    const raw = MacroValueMath.number(macro.defaultValue);
    const range = MacroValueMath.range(macro);

    if (raw === null) {
      return 0.5;
    }

    if (range === null) {
      return MacroValueMath.unit(raw);
    }

    if (macro.curve === "exp" && range.min > 0 && raw > 0) {
      return MacroValueMath.unit(Math.log(raw / range.min) / Math.log(range.max / range.min));
    }

    return MacroValueMath.unit((raw - range.min) / (range.max - range.min));
  }

  static denormalize(macro: MacroDef, value01: number): string
  {
    const range = MacroValueMath.range(macro);
    const normalized = MacroValueMath.unit(value01);

    if (range === null) {
      return MacroValueMath.format(normalized);
    }

    if (macro.curve === "exp" && range.min > 0) {
      const value = range.min * Math.pow(range.max / range.min, normalized);

      return MacroValueMath.format(Math.min(Math.max(value, range.min), range.max));
    }

    return MacroValueMath.format(range.min + (range.max - range.min) * normalized);
  }

  static display(macro: MacroDef): string
  {
    return MacroValueMath.denormalize(macro, MacroValueMath.normalize(macro));
  }

  static range(macro: MacroDef): { readonly min: number; readonly max: number } | null
  {
    if (macro.range === null) {
      return null;
    }

    const parts = macro.range.split("..").map((part) => Number.parseFloat(part));
    const first = parts[0];
    const second = parts[1];

    if (parts.length !== 2 || first === undefined || second === undefined || !Number.isFinite(first) || !Number.isFinite(second)) {
      return null;
    }

    const min = Math.min(first, second);
    const max = Math.max(first, second);

    return max > min ? { min, max } : null;
  }

  private static number(value: string | null): number | null
  {
    if (value === null) {
      return null;
    }

    const parsed = Number.parseFloat(value);

    return Number.isFinite(parsed) ? parsed : null;
  }

  private static format(value: number): string
  {
    return String(Number(value.toFixed(3)));
  }

  private static unit(value: number): number
  {
    return Math.max(0, Math.min(1, value));
  }
}
