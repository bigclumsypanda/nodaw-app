import type { MacroDef } from "../Types/ScoreAst";

export class MacroValue
{
  static of(macro: Pick<MacroDef, "defaultValue" | "range">): number | null
  {
    const value = macro.defaultValue === null ? Number.NaN : Number.parseFloat(macro.defaultValue);

    if (!Number.isFinite(value)) {
      return null;
    }

    const range = macro.range?.split("..").map(Number);
    const low = range?.[0];
    const high = range?.[1];
    const bounded = low !== undefined && high !== undefined && Number.isFinite(low) && Number.isFinite(high);

    return bounded ? Math.min(Math.max(value, Math.min(low, high)), Math.max(low, high)) : value;
  }
}
