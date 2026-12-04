import { SLIDER_DEFAULT_TICK_FRACTIONS } from "../Config/SliderScaleConfig";
import type { SliderTick } from "../Interfaces/SliderTick";

export class SliderTicks
{
  static even(min: number, max: number): SliderTick[]
  {
    return SLIDER_DEFAULT_TICK_FRACTIONS.map((fraction) => ({ value: min + (max - min) * fraction }));
  }

  static labelled(values: readonly number[], format: (value: number) => string): SliderTick[]
  {
    return values.map((value) => ({ value, label: format(value) }));
  }

  static decibels(values: readonly number[], marks: readonly number[] = []): SliderTick[]
  {
    return [...SliderTicks.labelled(values, (value) => (value > 0 ? `+${value}` : String(value))), ...marks.map((value) => ({ value }))];
  }
}
