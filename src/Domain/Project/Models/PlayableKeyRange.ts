export class PlayableKeyRange
{
  static read(value: unknown): readonly [number, number] | null
  {
    if (!Array.isArray(value) || value.length !== 2) {
      return null;
    }

    const [low, high] = value as unknown[];

    return PlayableKeyRange.key(low) && PlayableKeyRange.key(high) && low < high ? [low, high] : null;
  }

  private static key(value: unknown): value is number
  {
    return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 127;
  }
}
