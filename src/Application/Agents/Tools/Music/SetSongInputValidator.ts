import { MusicToolInput } from "./MusicToolInput";

export class SetSongInputValidator
{
  private static readonly SHAPES: Readonly<Record<string, string>> = { form: "{section, bars}", chords: "{section, symbols}", sections: "{section, …}" };
  private static readonly HEADER_TEXT = 'header must be an object like {tempo, keyTonic, keyMode, meterNum, meterDen}, or the score\'s text like "tempo=92 key=D:dorian meter=4/4"';
  private static readonly TEXT: Readonly<Record<string, string>> = { form: '"intro:4 A:8 B/calm:8"', chords: '"A: i7 | IV9"', sections: "nothing (sections take JSON only)" };

  static validate(input: Record<string, unknown>): string | null
  {
    const revision = MusicToolInput.string(input, "revision", "revision", { required: true, max: 128 });

    if (revision !== null) {
      return revision;
    }

    if (input["header"] !== undefined) {
      const headerRecord = typeof input["header"] === "string" ? SetSongInputValidator.HEADER_TEXT : MusicToolInput.record(input["header"], "header");

      if (headerRecord !== null) {
        return headerRecord;
      }

      const header = input["header"] as Record<string, unknown>;

      const problem = MusicToolInput.number(header, "tempo", "header.tempo", { min: 20, max: 400 })
        ?? MusicToolInput.string(header, "keyTonic", "header.keyTonic", { max: 8 })
        ?? MusicToolInput.string(header, "keyMode", "header.keyMode", { max: 32 })
        ?? MusicToolInput.number(header, "meterNum", "header.meterNum", { integer: true, min: 1, max: 32 })
        ?? MusicToolInput.number(header, "meterDen", "header.meterDen", { integer: true, min: 1, max: 32 })
        ?? MusicToolInput.number(header, "swing", "header.swing", { min: 0, max: 1 })
        ?? MusicToolInput.number(header, "seed", "header.seed", { integer: true, min: 0 })
        ?? MusicToolInput.number(header, "gen", "header.gen", { integer: true, min: 1 });

      if (problem !== null) {
        return problem;
      }
    }

    for (const key of ["sections", "chords", "form"]) {
      const value = input[key];

      if (value === undefined || (Array.isArray(value) && value.length === 0)) {
        continue;
      }

      if (typeof value === "string") {
        return `${key} must be an array of ${SetSongInputValidator.SHAPES[key] ?? "objects"}, or the score's text like ${SetSongInputValidator.TEXT[key] ?? "the score shows"}`;
      }

      const arrayProblem = MusicToolInput.array(value, key, 64);

      if (arrayProblem !== null) {
        return arrayProblem;
      }

      for (const [index, entry] of (value as unknown[]).entries()) {
        const item = `${key}[${index}]`;
        const recordProblem = MusicToolInput.record(entry, item);

        if (recordProblem !== null) {
          return recordProblem;
        }

        const record = entry as Record<string, unknown>;

        const common = MusicToolInput.string(record, "section", `${item}.section`, { required: true, max: 64 })
          ?? MusicToolInput.string(record, "variant", `${item}.variant`, { max: 64 });

        if (common !== null) {
          return common;
        }

        let specific: string | null = null;

        if (key === "form") {
          specific = MusicToolInput.number(record, "bars", `${item}.bars`, { integer: true, min: 1, max: 64 });
        } else if (key === "sections") {
          specific = MusicToolInput.number(record, "tempo", `${item}.tempo`, { min: 20, max: 400 })
            ?? MusicToolInput.string(record, "keyTonic", `${item}.keyTonic`, { max: 8 })
            ?? MusicToolInput.string(record, "keyMode", `${item}.keyMode`, { max: 32 })
            ?? MusicToolInput.number(record, "meterNum", `${item}.meterNum`, { integer: true, min: 1, max: 32 })
            ?? MusicToolInput.number(record, "meterDen", `${item}.meterDen`, { integer: true, min: 1, max: 32 });
        } else if (!Array.isArray(record["symbols"]) || record["symbols"].length > 64 || !record["symbols"].every((symbol) => typeof symbol === "string" && symbol.length <= 32)) {
          specific = `${item}.symbols must be an array of up to 64 short strings`;
        }

        if (specific !== null) {
          return specific;
        }
      }
    }

    if (input["master"] !== undefined) {
      const masterRecord = MusicToolInput.record(input["master"], "master");

      if (masterRecord !== null) {
        return masterRecord;
      }

      for (const [key, value] of Object.entries(input["master"] as Record<string, unknown>)) {
        if (typeof value !== "string" && typeof value !== "number") {
          return `master.${key} must be a string or number`;
        }

        if (typeof value === "string" && value.length > 256) {
          return `master.${key} must be at most 256 characters`;
        }
      }
    }

    return null;
  }
}
