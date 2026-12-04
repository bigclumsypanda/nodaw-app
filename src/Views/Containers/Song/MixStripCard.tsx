import { useTranslation } from "react-i18next";

import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { TrackBadge } from "@/Views/Components/Instruments/TrackBadge";
import { Button } from "@/Views/Components/Ui/button";
import { Slider } from "@/Views/Components/Ui/slider";
import { useSliderDraft } from "@/Views/Hooks/App/useSliderDraft";
import { cn } from "@/Views/Lib/Cn/cn";
import { SliderTicks } from "@/Views/Models/App/Models/SliderTicks";
import {
  MIX_DRAWER_AUTOMATION_TARGETS,
  MIX_DRAWER_LEVEL_RANGE,
  MIX_DRAWER_LEVEL_STEP,
  MIX_DRAWER_LEVEL_TICKS,
  MIX_DRAWER_PAN_RANGE,
  MIX_DRAWER_PAN_TICKS,
} from "@/Views/Models/Song/Config/MixDrawerConfig";
import type { MixStripCardProps } from "@/Views/Models/Song/Interfaces/MixStripCardProps";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";
import { PanLabel } from "@/Views/Models/Song/Models/PanLabel";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { LevelMeter } from "./LevelMeter";
import { MacroSliderRow } from "./MacroSliderRow";
import { MixAutoBadge } from "./MixAutoBadge";
import { MixAutomatedMark } from "./MixAutomatedMark";

const LEVEL_MARKS = SliderTicks.decibels(MIX_DRAWER_LEVEL_TICKS);

export function MixStripCard({ track, strip, identity, selected, telemetry, meterSlot, labelFor, onApply, onPreview, onCommitControl, onSelectTrack, onOpenEffects }: MixStripCardProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();

  const level = useSliderDraft(
    strip.levelDb,
    (value) => onApply(MixDrawerCommands.setLevel(track, value)),
    (value) => onPreview?.(track, value === null ? null : { levelDeltaDb: value - strip.levelDb }),
  );

  return (
    <div
      className={cn("flex w-80 shrink-0 flex-col gap-2 rounded-lg border bg-background p-2.5 transition-colors", selected && "border-primary/60 bg-primary/5 ring-1 ring-primary/30")}
      data-selected={selected ? "true" : undefined}
      data-testid={`mix-strip-${track}`}
    >
      <div className="flex items-center gap-2">
        {identity !== null && <TrackBadge instrument={identity.instrument} role={identity.role} testId={`mix-strip-instrument-${track}`} />}
        <button
          className="min-w-0 flex-1 truncate text-left text-sm font-medium hover:text-primary"
          data-testid={`mix-strip-select-${track}`}
          type="button"
          onClick={() => onSelectTrack?.(track)}
        >
          {track}
        </button>
        <Button
          aria-label={t("bootstrap.fx.open", { track })}
          className="h-6 px-2 text-[11px]"
          data-testid={`mix-fx-open-${track}`}
          size="sm"
          variant={strip.effects.length > 0 ? "secondary" : "ghost"}
          onClick={() => onOpenEffects(track)}
        >
          {strip.effects.length > 0 ? t("bootstrap.fx.buttonCount", { count: strip.effects.length }) : t("bootstrap.fx.button")}
        </Button>
        {strip.auto !== null && <MixAutoBadge decision={strip.auto} />}
        <MixAutomatedMark sections={strip.automated["level"] ?? []} testId={`mix-automated-level-${track}`} />
        <span className={cn("shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors", level.dragging && "bg-primary text-primary-foreground")}>
          {t("bootstrap.boardLevelValue", { value: level.value.toFixed(1) })}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 gap-3">
        <div className="flex shrink-0 items-stretch gap-1.5 pl-7">
          <Slider
            aria-label={t("bootstrap.mixLevel", { track })}
            aria-valuetext={t("bootstrap.boardLevelValue", { value: level.value.toFixed(1) })}
            className="min-h-24!"
            markLabels="always"
            marks={LEVEL_MARKS}
            max={MIX_DRAWER_LEVEL_RANGE[1]}
            min={MIX_DRAWER_LEVEL_RANGE[0]}
            orientation="vertical"
            step={MIX_DRAWER_LEVEL_STEP}
            {...level.sliderProps}
          />
          <LevelMeter axis="vertical" className="w-1.5" label={t("bootstrap.mixMeter", { track })} slot={meterSlot} telemetry={telemetry} testId={`mix-meter-${track}`} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5">
          <div className="flex items-center gap-1.5 [&>*:first-child]:flex-1">
            <ValueSlider
              ariaLabel={t("bootstrap.mixPan", { track })}
              disabled={locked}
              format={(value) => PanLabel.format(value / 100)}
              label={t("bootstrap.mixPanShort")}
              max={MIX_DRAWER_PAN_RANGE[1] * 100}
              min={MIX_DRAWER_PAN_RANGE[0] * 100}
              step={1}
              ticks={MIX_DRAWER_PAN_TICKS}
              value={strip.pan * 100}
              onCommit={(value) => onApply(MixDrawerCommands.setPan(track, value / 100))}
              onPreview={(value) => onPreview?.(track, value === null ? null : { pan: value / 100 })}
            />
            <MixAutomatedMark sections={strip.automated["pan"] ?? []} testId={`mix-automated-pan-${track}`} />
          </div>
          <div className="flex flex-1 flex-col justify-evenly gap-1" data-testid={`mix-controls-${track}`}>
            {strip.controls.map((control) => (
              <MacroSliderRow
                key={control.key}
                ariaLabel={control.kind === "macro" ? `${track}.${control.name}` : labelFor(control)}
                automatedIn={strip.automated[MIX_DRAWER_AUTOMATION_TARGETS[control.target] ?? ""] ?? []}
                compact
                display={control.display}
                format={control.format}
                inactive={!control.active}
                label={labelFor(control)}
                target={control.target}
                testId={`mix-control-${track}.${control.name}`}
                value01={control.value01}
                onCommit={(value01) => onCommitControl(track, control, value01)}
              />
            ))}
            {strip.controls.length === 0 && <p className="text-xs text-muted-foreground">{t("bootstrap.mixNoControls")}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
