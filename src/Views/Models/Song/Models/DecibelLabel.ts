export class DecibelLabel
{
  static format(value: number): string
  {
    const rounded = Math.round(value * 10) / 10;

    return rounded > 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
  }
}
