import type { SongPosition } from "../Types/SongPosition";

export class FxStopPositions
{
  private static readonly WORD = /^@(\d{1,4}(?:\.\d{1,2})?(?:,\d{1,4}(?:\.\d{1,2})?){0,63})$/u;

  static parse(word: string): SongPosition[] | null
  {
    const match = FxStopPositions.WORD.exec(word);

    if (match === null) {
      return null;
    }

    const positions = (match[1] ?? "").split(",").map((part) => {
      const [bar = "", beat = "1"] = part.split(".");

      return { bar: Number(bar), beat: Number(beat) };
    });

    if (positions.some((position) => position.bar < 1 || position.beat < 1)) {
      return null;
    }

    return positions.sort((left, right) => left.bar - right.bar || left.beat - right.beat);
  }
}
