import { Slider as SliderPrimitive } from "radix-ui";
import * as React from "react";

import { cn } from "@/Views/Lib/Cn/cn";
import { DragFocus } from "@/Views/Lib/Drag/DragFocus";
import { SliderFineDrag } from "@/Views/Lib/Drag/SliderFineDrag";
import { SLIDER_THUMB_HALF_PX } from "@/Views/Models/App/Config/SliderScaleConfig";
import type { SliderTick } from "@/Views/Models/App/Interfaces/SliderTick";

function markOffset(value: number, min: number, max: number): string
{
  const span = max - min;
  const fraction = span === 0 ? 0 : Math.min(1, Math.max(0, (value - min) / span));

  return `calc(${SLIDER_THUMB_HALF_PX}px + ${fraction} * (100% - ${SLIDER_THUMB_HALF_PX * 2}px))`;
}

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  orientation,
  marks,
  markLabels = "hover",
  "aria-label": ariaLabel,
  "aria-valuetext": ariaValueText,
  onPointerDownCapture,
  step = 1,
  disabled,
  inverted,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  readonly marks?: readonly SliderTick[];
  readonly markLabels?: "hover" | "always";
})
{
  const _values = React.useMemo(() => {
    if (Array.isArray(value)) {
      return value;
    }

    if (Array.isArray(defaultValue)) {
      return defaultValue;
    }

    return [min, max];
  }, [value, defaultValue, min, max]);

  const vertical = orientation === "vertical";
  const labelled = (marks ?? []).filter((mark) => mark.label !== undefined);

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      orientation={orientation}
      step={step}
      disabled={disabled}
      inverted={inverted}
      onPointerDownCapture={(event) => {
        DragFocus.follow(event.currentTarget, event);
        onPointerDownCapture?.(event);

        const only = Array.isArray(value) && value.length === 1 ? value[0] : undefined;

        if (event.button !== 0 || only === undefined || props.onValueChange === undefined || disabled === true || inverted === true) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();

        SliderFineDrag.begin(event.currentTarget, event.nativeEvent, {
          value: only,
          min,
          max,
          step,
          vertical,
          change: (next) => props.onValueChange?.([next]),
          commit: (next) => props.onValueCommit?.([next]),
        });
      }}
      className={cn(
        "group/slider relative flex min-h-5 w-full cursor-pointer touch-none items-center select-none transition-opacity data-[disabled]:cursor-default data-[orientation=vertical]:min-w-5 data-[disabled]:opacity-50 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className={cn(
          "relative grow overflow-hidden rounded-full bg-muted data-[orientation=horizontal]:h-1.5 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1.5",
        )}
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className={cn("absolute bg-primary data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full")}
        />
        {marks?.map((mark) => (
          <span
            key={mark.value}
            aria-hidden="true"
            data-slot="slider-mark"
            className={cn(
              "pointer-events-none absolute bg-background",
              vertical ? "inset-x-0 h-px translate-y-1/2" : "inset-y-0 w-px -translate-x-1/2",
              mark.label === undefined ? "opacity-60" : "opacity-90",
            )}
            style={vertical ? { bottom: markOffset(mark.value, min, max) } : { left: markOffset(mark.value, min, max) }}
          />
        ))}
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          aria-label={ariaLabel}
          aria-valuetext={ariaValueText}
          className="block size-4 shrink-0 cursor-grab rounded-full border-2 border-primary bg-background shadow-md ring-ring/40 transition-[color,box-shadow,transform] hover:ring-4 focus-visible:ring-4 focus-visible:outline-hidden active:scale-110 active:cursor-grabbing disabled:pointer-events-none disabled:opacity-50 group-data-drag-active/slider:scale-110 group-data-drag-active/slider:bg-primary group-data-drag-active/slider:ring-4 group-data-drag-active/slider:ring-primary/35"
        />
      ))}
      {labelled.length > 0 && (
        <span
          aria-hidden="true"
          data-slot="slider-mark-labels"
          className={cn(
            "pointer-events-none absolute z-10 text-[9px] leading-none text-muted-foreground/80 tabular-nums transition-opacity duration-200",
            vertical ? "inset-y-0 right-full mr-1.5 w-6" : "inset-x-0 top-full h-2.5",
            markLabels === "hover" && "opacity-0 group-hover/slider:opacity-100 group-has-[:focus-visible]/slider:opacity-100 group-data-drag-active/slider:opacity-100",
          )}
        >
          {labelled.map((mark) => (
            <span
              key={mark.value}
              className={cn("absolute", vertical ? "right-0 translate-y-1/2" : "-translate-x-1/2")}
              style={vertical ? { bottom: markOffset(mark.value, min, max) } : { left: markOffset(mark.value, min, max) }}
            >
              {mark.label}
            </span>
          ))}
        </span>
      )}
    </SliderPrimitive.Root>
  );
}

export { Slider };
