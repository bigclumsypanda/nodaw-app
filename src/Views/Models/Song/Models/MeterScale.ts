import { METER_CEILING_DB, METER_FLOOR_DB } from "../Config/PlaybackTelemetryConfig";

export class MeterScale
{
  // `peak` is linear (1 = 0 dBFS).
  static fraction(peak: number): number
  {
    if (peak <= 0) {
      return 0;
    }

    return MeterScale.position(20 * Math.log10(peak));
  }

  static position(decibels: number): number
  {
    return Math.min(Math.max((decibels - METER_FLOOR_DB) / (METER_CEILING_DB - METER_FLOOR_DB), 0), 1);
  }
}
