export class PanLabel
{
  static format(pan: number): string
  {
    const percent = Math.round(pan * 100);

    if (percent === 0) {
      return "C";
    }

    return `${percent < 0 ? "L" : "R"} ${Math.abs(percent)}`;
  }
}
