import { SCORE_PLUGIN_SOUND_REFERENCE } from "@/Domain/Music/Score/Config/ScorePatterns";

export class ScoreValueValidator
{
  static readonly TRACK_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_-]*)*$/;
  static readonly SOUND_REFERENCE = /^[A-Za-z0-9_][A-Za-z0-9_-]*(?:\/[A-Za-z0-9_][A-Za-z0-9_-]*)*(?:@\d+:\d+)?$/;
  static readonly SECTION_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;
  static readonly PATCH_NAME = /^[a-z0-9][a-z0-9_-]*$/;

  static readonly PARAM_KEY = /^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*)?$/;
  static readonly MACRO_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
  static readonly MACRO_TARGET = /^(?:gen|sound|mix|send|drum)\.[A-Za-z][A-Za-z0-9_.]*$/;
  static readonly ARTICULATION = /^[a-z][a-z-]{0,31}$/;
  static readonly CHAIN = /^[a-z][a-z0-9-]{0,31}$/;
  private static readonly RANGE = /^(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)$/;
  private static readonly CURVES = new Set(["lin", "exp", "log"]);

  static identifier(value: string, label: string, pattern: RegExp): string | null
  {
    if (value.length > 64) {
      return `${label} \`${value}\` must be at most 64 characters.`;
    }

    return pattern.test(value) ? null : `${label} \`${value}\` is not a valid name.`;
  }

  static safeText(value: string, label: string): string | null
  {
    if (value.includes('"')) {
      return `${label} cannot contain quotes or control characters.`;
    }

    for (const character of value) {
      const code = character.codePointAt(0) ?? 0;

      if (code < 0x20 || code === 0x7f) {
        return `${label} cannot contain quotes or control characters.`;
      }
    }

    return null;
  }

  static articulation(value: string | null | undefined): string | null
  {
    if (value === null || value === undefined || ScoreValueValidator.ARTICULATION.test(value)) {
      return null;
    }

    return `Track articulation \`${value}\` must be one lowercase word such as \`pizzicato\`.`;
  }

  static chain(value: string | null | undefined): string | null
  {
    if (value === null || value === undefined || ScoreValueValidator.CHAIN.test(value) || SCORE_PLUGIN_SOUND_REFERENCE.test(value)) {
      return null;
    }

    return `Track chain \`${value}\` must be one lowercase word such as \`guitar-crunch\` or \`none\`, or a plugin effect \`plugin/<alias>/<sound>\`.`;
  }

  static positiveInteger(value: number, label: string, max?: number): string | null
  {
    if (!Number.isInteger(value) || value < 1) {
      return `${label} must be a whole number of at least 1.`;
    }

    if (max !== undefined && value > max) {
      return `${label} must be at most ${max}.`;
    }

    return null;
  }

  static formIndex(index: number, length: number, insertion: boolean): string | null
  {
    const max = insertion ? length : length - 1;

    return Number.isInteger(index) && index >= 0 && index <= max ? null : `Form index must be a whole number between 0 and ${max}.`;
  }

  static variant(variant: string | null): string | null
  {
    return variant === null ? null : ScoreValueValidator.identifier(variant, "Variant name", ScoreValueValidator.SECTION_NAME);
  }

  static validRange(value: string): boolean
  {
    const match = ScoreValueValidator.RANGE.exec(value);

    return match !== null && Number(match[1]) <= Number(match[2]);
  }

  static validCurve(value: string): boolean
  {
    return ScoreValueValidator.CURVES.has(value);
  }

  static params(values: Readonly<Record<string, string | number>>, label: string): string | null
  {
    for (const [key, value] of Object.entries(values)) {
      if (!ScoreValueValidator.PARAM_KEY.test(key)) {
        return `${label} parameter name \`${key}\` must start with a letter and contain only letters and digits (one \`.\` may group it, like \`fill.style\`).`;
      }

      if (typeof value === "number" && !Number.isFinite(value)) {
        return `${label} parameter \`${key}\` must be a finite number.`;
      }

      if (typeof value === "string") {
        const problem = ScoreValueValidator.safeText(value, `${label} parameter \`${key}\``);

        if (problem !== null) {
          return problem;
        }
      }
    }

    return null;
  }

  static clipParams(values: Readonly<Record<string, string | number | boolean>>): string | null
  {
    for (const [key, value] of Object.entries(values)) {
      if (!ScoreValueValidator.PARAM_KEY.test(key)) {
        return `Parameter name \`${key}\` must start with a letter and contain only letters and digits (one \`.\` may group it, like \`fill.style\`).`;
      }

      if (typeof value === "string") {
        const problem = ScoreValueValidator.safeText(value, `Parameter \`${key}\``);

        if (problem !== null) {
          return problem;
        }
      }

      if (typeof value === "number") {
        if (!Number.isFinite(value)) {
          return `Parameter \`${key}\` must be a finite number.`;
        }

        const outOfRange = ScoreValueValidator.paramBound(key, value);

        if (outOfRange !== null) {
          return outOfRange;
        }
      }

      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        return `Parameter \`${key}\` must be a string, number or boolean.`;
      }
    }

    return null;
  }

  private static paramBound(key: string, value: number): string | null
  {
    if (key === "transpose" && Math.abs(value) > 48) {
      return "Parameter `transpose` must be within ±48 semitones.";
    }

    if ((key === "vel" || key === "velocity") && (value < 1 || value > 127)) {
      return `Parameter \`${key}\` must be between 1 and 127.`;
    }

    return key === "humanize" && (value < 0 || value > 1) ? "Parameter `humanize` must be between 0 and 1." : null;
  }
}
