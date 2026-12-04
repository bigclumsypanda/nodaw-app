export class ByteSizeLabel
{
  private static readonly UNITS: readonly string[] = ["B", "KiB", "MiB", "GiB", "TiB"];

  static format(bytes: number): string
  {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return "0 B";
    }

    const exponent = Math.min(ByteSizeLabel.UNITS.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const value = bytes / 1024 ** exponent;
    const unit = ByteSizeLabel.UNITS[exponent] ?? "B";
    const rounded = value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1);

    return `${rounded} ${unit}`;
  }
}
