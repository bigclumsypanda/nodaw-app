import { MAX_TUNING_STRINGS, STRING_TUNINGS } from "../Config/StringTunings";
import { MidiPitch } from "./MidiPitch";

export class StringTuning
{
  static parse(value: string): readonly number[] | null
  {
    if (Object.hasOwn(STRING_TUNINGS, value)) {
      return STRING_TUNINGS[value as keyof typeof STRING_TUNINGS];
    }

    const strings = value.split("-").map((token) => MidiPitch.fromAbsolute(token));

    if (strings.length < 2 || strings.length > MAX_TUNING_STRINGS || strings.some((midi, index) => midi === null || (index > 0 && midi <= (strings[index - 1] ?? 0)))) {
      return null;
    }

    return strings as number[];
  }

  static names(): readonly string[]
  {
    return Object.keys(STRING_TUNINGS);
  }
}
