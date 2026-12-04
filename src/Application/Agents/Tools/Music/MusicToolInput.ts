import { ScoreClipAddressParser } from "@/Domain/Transactions/Models/ScoreClipAddressParser";

export class MusicToolInput
{
  static record(value: unknown, label: string): string | null
  {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? null : `${label} must be an object`;
  }

  static array(value: unknown, label: string, max: number): string | null
  {
    if (!Array.isArray(value)) {
      return `${label} must be an array`;
    }

    if (value.length === 0) {
      return `${label} must not be empty`;
    }

    return value.length > max ? `${label} must hold at most ${max} items` : null;
  }

  static string(record: Record<string, unknown>, key: string, label: string, options: { readonly required?: boolean; readonly max?: number; readonly pattern?: RegExp } = {}): string | null
  {
    const value = record[key];

    if (value === undefined) {
      return options.required === true ? `${label} is required` : null;
    }

    if (typeof value !== "string" || value.trim() === "") {
      return `${label} must be a non-empty string`;
    }

    if (options.max !== undefined && value.length > options.max) {
      return `${label} must be at most ${options.max} characters`;
    }

    return options.pattern !== undefined && !options.pattern.test(value) ? `${label} has invalid characters` : null;
  }

  static number(record: Record<string, unknown>, key: string, label: string, options: { readonly min?: number; readonly max?: number; readonly integer?: boolean } = {}): string | null
  {
    const value = record[key];

    if (value === undefined) {
      return null;
    }

    if (typeof value !== "number" || !Number.isFinite(value)) {
      return `${label} must be a finite number`;
    }

    if (options.integer === true && !Number.isInteger(value)) {
      return `${label} must be a whole number`;
    }

    if (options.min !== undefined && value < options.min) {
      return `${label} must be at least ${options.min}`;
    }

    return options.max !== undefined && value > options.max ? `${label} must be at most ${options.max}` : null;
  }

  static oneOf(record: Record<string, unknown>, key: string, label: string, values: readonly string[]): string | null
  {
    const value = record[key];

    if (value === undefined) {
      return null;
    }

    return typeof value === "string" && values.includes(value) ? null : `${label} must be one of ${values.join(", ")}`;
  }

  static boolean(record: Record<string, unknown>, key: string, label: string): string | null
  {
    const value = record[key];

    return value === undefined || typeof value === "boolean" ? null : `${label} must be a boolean`;
  }

  static params(record: Record<string, unknown>, key: string, label: string, maxKeys = 64): string | null
  {
    const value = record[key];

    if (value === undefined) {
      return `${label} is required`;
    }

    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return `${label} must be an object`;
    }

    const entries = Object.entries(value as Record<string, unknown>);

    if (entries.length > maxKeys) {
      return `${label} must hold at most ${maxKeys} entries`;
    }

    for (const [entryKey, entryValue] of entries) {
      if (typeof entryValue !== "number" && typeof entryValue !== "string" && typeof entryValue !== "boolean") {
        return `${label}.${entryKey} must be a string, number or boolean`;
      }

      if (typeof entryValue === "number" && !Number.isFinite(entryValue)) {
        return `${label}.${entryKey} must be finite`;
      }

      if (typeof entryValue === "string" && entryValue.length > 4_096) {
        return `${label}.${entryKey} must be at most 4096 characters`;
      }
    }

    return null;
  }

  static macros(record: Record<string, unknown>, label: string): string | null
  {
    const value = record["macros"];

    if (value === undefined) {
      return null;
    }

    const arrayProblem = MusicToolInput.array(value, label, 16);

    if (arrayProblem !== null) {
      return arrayProblem;
    }

    for (const [index, entry] of (value as unknown[]).entries()) {
      const item = `${label}[${index}]`;
      const recordProblem = MusicToolInput.record(entry, item);

      if (recordProblem !== null) {
        return recordProblem;
      }

      const macro = entry as Record<string, unknown>;

      const problem = MusicToolInput.string(macro, "name", `${item}.name`, { required: true, max: 64 })
        ?? MusicToolInput.string(macro, "target", `${item}.target`, { required: true, max: 64 })
        ?? MusicToolInput.string(macro, "range", `${item}.range`, { max: 32 })
        ?? MusicToolInput.string(macro, "default", `${item}.default`, { max: 32 })
        ?? MusicToolInput.oneOf(macro, "curve", `${item}.curve`, ["lin", "exp", "log"]);

      if (problem !== null) {
        return problem;
      }
    }

    return null;
  }

  static clips(record: Record<string, unknown>, label: string): string | null
  {
    const value = record["clips"];

    if (value === undefined) {
      return null;
    }

    const arrayProblem = MusicToolInput.array(value, label, 64);

    if (arrayProblem !== null) {
      return arrayProblem;
    }

    for (const [index, entry] of (value as unknown[]).entries()) {
      const item = `${label}[${index}]`;
      const recordProblem = MusicToolInput.record(entry, item);

      if (recordProblem !== null) {
        return recordProblem;
      }

      const clip = entry as Record<string, unknown>;

      const problem = MusicToolInput.string(clip, "section", `${item}.section`, { required: true, max: 64 })
        ?? MusicToolInput.string(clip, "variant", `${item}.variant`, { max: 64 })
        ?? MusicToolInput.number(clip, "occurrence", `${item}.occurrence`, { integer: true, min: 1 })
        ?? MusicToolInput.oneOf(clip, "kind", `${item}.kind`, ["chord", "line", "melody", "arp", "drums", "notes", "abc", "ref", "audio", "scratch"])
        ?? MusicToolInput.string(clip, "ref", `${item}.ref`, { max: 128 })
        ?? MusicToolInput.string(clip, "pattern", `${item}.pattern`, { max: 4_096 });

      if (problem !== null) {
        return problem;
      }

      if (clip["params"] !== undefined) {
        const paramsProblem = MusicToolInput.params(clip, "params", `${item}.params`);

        if (paramsProblem !== null) {
          return paramsProblem;
        }
      }
    }

    return null;
  }

  static address(value: unknown, label: string): string | null
  {
    return typeof value === "string" && ScoreClipAddressParser.parse(value) !== null ? null : `${label} must be track@section[#occurrence][/variant]`;
  }
}
