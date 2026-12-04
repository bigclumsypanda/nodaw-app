import { Slider } from "@/Views/Components/Ui/slider";
import { useSliderDraft } from "@/Views/Hooks/App/useSliderDraft";
import { cn } from "@/Views/Lib/Cn/cn";
import type { ValueSliderProps } from "@/Views/Models/App/Interfaces/ValueSliderProps";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";

export function ValueSlider({ label, ariaLabel, value, min, max, step, format, onCommit, onPreview, ticks, testId, disabled = false }: ValueSliderProps)
{
  const draft = useSliderDraft(value, onCommit, onPreview);

  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">{label}</span>
        <span className={cn("shrink-0 font-medium tabular-nums transition-colors", draft.dragging && "text-foreground")}>{format(draft.value)}</span>
      </span>
      <Slider
        aria-label={ariaLabel}
        aria-valuetext={format(draft.value)}
        disabled={disabled}
        marks={ticks ?? SliderTicks.even(min, max)}
        max={max}
        min={min}
        step={step}
        {...(testId === undefined ? {} : { "data-testid": testId })}
        {...draft.sliderProps}
      />
    </div>
  );
}
