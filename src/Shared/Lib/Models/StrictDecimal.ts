export class StrictDecimal
{
  private static readonly PATTERN = /^-?\d+(\.\d+)?$/u;

  static parse(value: string): number | null
  {
    if (!StrictDecimal.PATTERN.test(value)) {
      return null;
    }

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
  }

  static format(value: number): string
  {
    const shortest = String(value);

    if (!/e/iu.test(shortest)) {
      return shortest;
    }

    const trimmed = value.toFixed(9).replace(/0+$/u, "").replace(/\.$/u, "");

    return trimmed === "-0" ? "0" : trimmed;
  }
}
