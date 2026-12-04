export class SoundFmFields
{
  static integer(text: string, low: number, high: number, fallback: number): number
  {
    const parsed = Number(text.trim());

    return Number.isFinite(parsed) && text.trim() !== "" ? Math.min(high, Math.max(low, Math.round(parsed))) : fallback;
  }

  static quad(text: string, fallback: readonly [number, number, number, number]): [number, number, number, number]
  {
    const parts = text.split(",").map((part) => Number(part.trim()));
    const [first, second, third, fourth] = parts.map((part) => Math.min(99, Math.max(0, Math.round(part))));
    const valid = parts.length === 4 && parts.every((part) => Number.isFinite(part)) && first !== undefined && second !== undefined && third !== undefined && fourth !== undefined;

    return valid ? [first, second, third, fourth] : [...fallback];
  }
}
