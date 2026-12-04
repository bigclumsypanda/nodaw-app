import { Slider } from "@/Views/Components/Ui/slider";
import { Switch } from "@/Views/Components/Ui/switch";
import { useSliderDraft } from "@/Views/Hooks/App/useSliderDraft";
import { cn } from "@/Views/Lib/Cn/cn";
import { PLUGIN_PARAM_CONTINUOUS_STEPS, PLUGIN_PARAM_MAX_STEPS } from "@/Views/Models/Song/Config/PluginParamsConfig";
import type { PluginParamControlProps } from "@/Views/Models/Song/Interfaces/PluginParamControlProps";
import { PluginParamKinds } from "@/Views/Models/Song/Models/PluginParamKinds";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function PluginParamControl({ param, label, testId, onCommit }: PluginParamControlProps)
{
  const { locked } = useEditLock();
  const span = param.max - param.min;
  const value01 = span > 0 ? (param.value - param.min) / span : 0;
  const positions = param.steps === null ? PLUGIN_PARAM_CONTINUOUS_STEPS : Math.max(1, Math.min(param.steps, PLUGIN_PARAM_MAX_STEPS));
  const draft = useSliderDraft(Math.round(value01 * positions), (position) => onCommit(position / positions));
  const display = param.text ?? param.value.toFixed(2);
  let readout = display;

  if (draft.dragging) {
    readout = param.steps === null ? `${Math.round((draft.value / positions) * 100)}%` : String(draft.value);
  }

  if (PluginParamKinds.isSwitch(param)) {
    return (
      <label className="flex min-w-0 items-center justify-between gap-3 py-1" data-testid={testId}>
        <span className="truncate text-xs text-muted-foreground" title={param.name}>{label}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-muted-foreground tabular-nums">{display}</span>
          <Switch aria-label={param.name} checked={value01 >= 0.5} disabled={locked} size="sm" onCheckedChange={(on) => onCommit(on ? 1 : 0)} />
        </span>
      </label>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      <div className="flex min-w-0 items-baseline justify-between gap-2 text-xs">
        <span className="truncate text-muted-foreground" title={param.name}>{label}</span>
        <span className={cn("shrink-0 whitespace-nowrap tabular-nums text-muted-foreground transition-colors", draft.dragging && "font-medium text-foreground")}>{readout}</span>
      </div>
      <Slider aria-label={param.name} aria-valuetext={readout} disabled={locked} max={positions} step={1} {...draft.sliderProps} />
    </div>
  );
}
