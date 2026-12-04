import { CLEARABLE_TRACK_KEYS } from "../../Config/ClearableTrackKeysConfig";

export class ClearableTrackKeys
{
  static problem(track: Readonly<Record<string, unknown>>, item: string): string | null
  {
    const key = CLEARABLE_TRACK_KEYS.find((name) => track[name] !== undefined && typeof track[name] !== "string");

    return key === undefined ? null : `${item}.${key} must be a string`;
  }

  static values(entry: Readonly<Record<string, unknown>>): Partial<Record<(typeof CLEARABLE_TRACK_KEYS)[number], string | null>>
  {
    const values: Partial<Record<(typeof CLEARABLE_TRACK_KEYS)[number], string | null>> = {};

    for (const name of CLEARABLE_TRACK_KEYS) {
      const value = entry[name];

      if (typeof value === "string") {
        values[name] = value === "" ? null : value;
      }
    }

    return values;
  }
}
