import { METER_ACCENTS, SIXTEENTH_TICKS } from "../Config/GrooveTemplatesData";
import type { GrooveMeter } from "../Types/GrooveMeter";

export class MetricAccent
{
  private static readonly TEMPLATE_STEPS = 16;
  private static readonly EIGHTH_TICKS = 2 * SIXTEENTH_TICKS;

  static fitsTemplates(meter: GrooveMeter): boolean
  {
    return meter.num === 4 && meter.barTicks === MetricAccent.TEMPLATE_STEPS * SIXTEENTH_TICKS;
  }

  static of(step: number, meter: GrooveMeter): number
  {
    const ticks = step * SIXTEENTH_TICKS;

    if (ticks === 0) {
      return METER_ACCENTS.downbeat;
    }

    if (ticks % MetricAccent.beatTicks(meter) === 0) {
      return METER_ACCENTS.beat;
    }

    return ticks % MetricAccent.EIGHTH_TICKS === 0 ? METER_ACCENTS.eighth : METER_ACCENTS.sixteenth;
  }

  private static beatTicks(meter: GrooveMeter): number
  {
    const denominator = Math.round((meter.num * 4 * 960) / meter.barTicks);
    const compound = denominator === 8 && meter.num > 3 && meter.num % 3 === 0;

    if (compound) {
      return 3 * MetricAccent.EIGHTH_TICKS;
    }

    return Math.max(SIXTEENTH_TICKS, Math.round((4 * 960) / Math.max(1, denominator)));
  }
}
