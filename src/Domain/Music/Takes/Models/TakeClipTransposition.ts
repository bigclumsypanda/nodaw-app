import { TAKE_CLIP } from "../Config/TakeClipConfig";
import type { TakeClipInput } from "../Interfaces/TakeClipInput";
import { TakePitchSpeller } from "./TakePitchSpeller";

export class TakeClipTransposition
{
  static of(input: TakeClipInput, key: { readonly tonic: number; readonly mode: string }, warnings: string[]): number
  {
    const written = input.params["semitones"];
    const songMinor = TakePitchSpeller.isMinorMode(input.section.keyMode);
    const takeMinor = TakePitchSpeller.isMinorMode(key.mode);

    if (input.stem !== "drums" && songMinor !== takeMinor) {
      warnings.push(
        `Take ${input.take.name} is in ${TakePitchSpeller.noteName(key.tonic, key.tonic, key.mode)} ${takeMinor ? "minor" : "major"} and the song in ${
          songMinor ? "a minor" : "a major"
        } key; the ${input.stem} keep their own mode.`,
      );
    }

    const automatic = input.stem === "drums" ? 0 : TakeClipTransposition.nearest(input.section.keyTonic - key.tonic);
    const semitones = typeof written === "number" ? written : automatic;

    if (Math.abs(semitones) > TAKE_CLIP.naturalSemitones) {
      warnings.push(TakeClipTransposition.warning(input.take.name, semitones));
    }

    return semitones;
  }

  static warning(name: string, semitones: number): string
  {
    return `Take ${name} moves ${semitones > 0 ? "up" : "down"} ${Math.abs(semitones)} semitones; shifts beyond ±${TAKE_CLIP.naturalSemitones} sound less natural.`;
  }

  private static nearest(interval: number): number
  {
    const up = ((interval % 12) + 12) % 12;

    return up > 6 ? up - 12 : up;
  }
}
