import { useEffect, useState } from "react";

import { Slider } from "@/Views/Components/Ui/slider";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import type { ClipParamSliderProps } from "@/Views/Models/Song/Interfaces/ClipParamSliderProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function ClipParamSlider({ name, label, value, onCommit }: ClipParamSliderProps)
{
  const { locked } = useEditLock();
  const [dragged, setDragged] = useState(value);

  useEffect(() => {
    setDragged(value);
  }, [value]);

  return (
    <div className="flex h-8 items-center gap-2 text-xs text-muted-foreground" data-testid={`clip-param-${name}`}>
      <Slider
        aria-label={label}
        aria-valuetext={dragged.toFixed(2)}
        className="flex-1"
        disabled={locked}
        marks={SliderTicks.even(0, 1)}
        max={1}
        min={0}
        step={0.01}
        value={[dragged]}
        onValueChange={(values) => setDragged(values[0] ?? dragged)}
        onValueCommit={(values) => onCommit(Math.round((values[0] ?? dragged) * 100) / 100)}
      />
      <span className="w-8 text-right font-mono tabular-nums">{dragged.toFixed(2)}</span>
    </div>
  );
}
