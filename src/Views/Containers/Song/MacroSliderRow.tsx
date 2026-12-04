import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import { Slider } from "@/Views/Components/Ui/slider";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { useSliderDraft } from "@/Views/Hooks/App/useSliderDraft";
import { cn } from "@/Views/Lib/Cn/cn";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import { MACRO_SLIDER_POSITIONS } from "@/Views/Models/Song/Config/PluginParamsConfig";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { MixAutomatedMark } from "./MixAutomatedMark";

export interface MacroSliderRowProps
{
  readonly testId: string;
  readonly label: string;
  readonly ariaLabel: string;
  readonly value01: number;
  readonly display: string;
  readonly target: string;
  readonly inactive: boolean;
  readonly compact?: boolean;
  readonly format?: (value01: number) => string;
  readonly automatedIn?: readonly string[];
  readonly onCommit: (value01: number) => void;
}

export function MacroSliderRow({ testId, label, ariaLabel, value01, display, target, inactive, compact = false, format, automatedIn = [], onCommit }: MacroSliderRowProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const positions = MACRO_SLIDER_POSITIONS;
  const draft = useSliderDraft(Math.round(value01 * positions), (position) => onCommit(position / positions));
  const dragged = draft.value / positions;
  const readout = draft.dragging ? (format?.(dragged) ?? dragged.toFixed(2)) : display;

  return (
    <div className="flex items-center gap-2" data-inactive={inactive ? "true" : undefined} data-testid={testId}>
      <span className={cn("shrink-0 truncate text-muted-foreground", compact ? "w-20 text-[11px]" : "w-28 text-sm")} title={`${label} → ${target}`}>
        {label}
      </span>
      <Slider aria-label={ariaLabel} aria-valuetext={readout} className="flex-1" disabled={locked} marks={SliderTicks.even(0, positions)} max={positions} step={1} {...draft.sliderProps} />
      <span
        className={cn("shrink-0 text-right tabular-nums text-muted-foreground transition-colors", compact ? "w-8 text-[11px]" : "w-12 text-sm", draft.dragging && "font-medium text-foreground")}
      >
        {readout}
      </span>
      <MixAutomatedMark sections={automatedIn} testId={`${testId}-automated`} />
      {inactive && (
        <TooltipProvider delayDuration={0}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge className="h-5 px-1.5 text-[10px] text-warning" data-testid={`${testId}-inactive`} variant="outline">
                {t("bootstrap.mixMacroInactive")}
              </Badge>
            </TooltipTrigger>
            <TooltipContent data-testid={`${testId}-inactive-hint`}>{t("bootstrap.mixMacroInactiveHint")}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      )}
    </div>
  );
}
