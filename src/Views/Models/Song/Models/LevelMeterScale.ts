import { METER_COLOR_DB, METER_TICKS_DB } from "../Config/PlaybackTelemetryConfig";
import { MeterScale } from "./MeterScale";

export class LevelMeterScale
{
  static gradient(axis: "vertical" | "horizontal"): string
  {
    const safe = LevelMeterScale.percent(METER_COLOR_DB.safe);
    const hot = LevelMeterScale.percent(METER_COLOR_DB.hot);
    const zero = LevelMeterScale.zero();

    return `linear-gradient(${axis === "vertical" ? "to top" : "to right"}, var(--success) 0% ${safe}%, var(--warning) ${hot}% ${zero}%, var(--destructive) ${zero}%)`;
  }

  static zero(): number
  {
    return LevelMeterScale.percent(0);
  }

  static ticks(): readonly number[]
  {
    return METER_TICKS_DB.map((decibels) => LevelMeterScale.percent(decibels));
  }

  private static percent(decibels: number): number
  {
    return Math.round(MeterScale.position(decibels) * 1000) / 10;
  }
}
