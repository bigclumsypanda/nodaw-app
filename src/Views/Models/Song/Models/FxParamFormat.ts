export class FxParamFormat
{
  private static readonly HERTZ = new Set(["hp", "lp", "lowcut", "highcut", "mono"]);
  private static readonly DECIBELS = new Set(["thr", "knee", "makeup", "drive", "out", "ceiling"]);
  private static readonly MILLISECONDS = new Set(["att", "rel", "depth", "ms", "pre"]);
  private static readonly UNITS = new Set(["mix", "fb", "damp", "room", "spread", "depth01"]);

  static format(name: string, value: number): string
  {
    if (FxParamFormat.HERTZ.has(name)) {
      return FxParamFormat.hertz(value);
    }

    if (FxParamFormat.DECIBELS.has(name)) {
      return `${value > 0 && name !== "drive" ? "+" : ""}${value.toFixed(1)} dB`;
    }

    if (FxParamFormat.MILLISECONDS.has(name)) {
      return `${value < 10 ? value.toFixed(1) : Math.round(value)} ms`;
    }

    if (name === "ratio") {
      return `${value.toFixed(1)}:1`;
    }

    if (name === "rate") {
      return `${value.toFixed(2)} Hz`;
    }

    if (FxParamFormat.UNITS.has(name)) {
      return `${Math.round(value * 100)}%`;
    }

    return value.toFixed(2);
  }

  static hertz(value: number): string
  {
    return value >= 1000 ? `${(value / 1000).toFixed(value >= 10_000 ? 1 : 2)} kHz` : `${Math.round(value)} Hz`;
  }

  static step(name: string, range: readonly [number, number]): number
  {
    if (FxParamFormat.HERTZ.has(name)) {
      return 1;
    }

    if (FxParamFormat.DECIBELS.has(name) || name === "ratio") {
      return 0.5;
    }

    if (name === "voices") {
      return 1;
    }

    return range[1] - range[0] > 50 ? 1 : 0.01;
  }
}
