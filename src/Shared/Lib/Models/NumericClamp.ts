export class NumericClamp
{
  static clamp(value: number, min: number, max: number): number
  {
    return Math.max(min, Math.min(max, value));
  }

  static unit(value: number): number
  {
    return NumericClamp.clamp(value, 0, 1);
  }
}
