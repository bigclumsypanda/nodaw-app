export class TakeBeatMap
{
  static along(from: readonly number[], to: readonly number[], value: number): number
  {
    for (let index = 0; index < from.length - 1; index += 1) {
      const left = from[index] ?? 0;
      const right = from[index + 1] ?? left;

      if (value <= right || index === from.length - 2) {
        const share = right > left ? (value - left) / (right - left) : 0;

        return (to[index] ?? 0) + share * ((to[index + 1] ?? 0) - (to[index] ?? 0));
      }
    }

    return to[0] ?? 0;
  }
}
