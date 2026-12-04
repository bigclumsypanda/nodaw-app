import { SlidersVertical } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ValueSlider } from "@/Views/Components/App/ValueSlider";
import { Button } from "@/Views/Components/Ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/Views/Components/Ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import { Switch } from "@/Views/Components/Ui/switch";
import { MIX_DRAWER_GLUES, MIX_DRAWER_MONO_CHOICES, MIX_DRAWER_WIDTH_RANGE } from "@/Views/Models/Song/Config/MixDrawerConfig";
import type { MixMasterPopoverProps } from "@/Views/Models/Song/Interfaces/MixMasterPopoverProps";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { MixToneChart } from "./MixToneChart";

export function MixMasterPopover({ master, onApply, reference }: MixMasterPopoverProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const signed = (value: number): string => `${value > 0 ? "+" : ""}${value.toFixed(1)}`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button className="min-w-0 flex-1 justify-start gap-1.5 px-2" data-testid="mix-master-trigger" size="sm" variant="outline">
          <SlidersVertical aria-hidden="true" />
          <span className="truncate">{t("bootstrap.mixMasterSettings")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-3 text-xs" side="top">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.mixMasterTone")}</span>
          <Switch
            aria-label={t("bootstrap.mixMasterTone")}
            checked={master.tone === "auto"}
            data-testid="mix-master-tone"
            disabled={locked}
            size="sm"
            onCheckedChange={(on) => onApply(MixDrawerCommands.setMasterParam("tone", on ? "auto" : "off"))}
          />
        </span>
        <MixToneChart master={master} />
        <span className="font-mono" data-testid="mix-master-eq">
          {master.bands.length === 0 ? t("bootstrap.mixMasterNoEq") : master.bands.map((band) => `${signed(band.gainDb)} dB @ ${band.hz} Hz`).join(" · ")}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground" data-testid="mix-master-loudness">
            {t(`bootstrap.mixMasterLoudness.${master.loudness.source}`, { gain: signed(master.loudness.gainDb), target: master.loudness.targetLufs })}
          </span>
          {master.loudness.source === "explicit" && (
            <Button
              data-testid="mix-master-loudness-auto"
              disabled={locked}
              size="sm"
              variant="ghost"
              onClick={() => onApply(MixDrawerCommands.setMasterParam("loudness", "auto"))}
            >
              {t("bootstrap.mixMasterLoudnessAuto")}
            </Button>
          )}
        </span>
        <div className="flex flex-col gap-1" data-testid="mix-master-reference-row">
          <span className="flex items-center justify-between gap-2">
            <span>{t("bootstrap.mixMasterReference")}</span>
            <span className="truncate font-mono" data-testid="mix-master-reference">{master.reference ?? t("bootstrap.mixMasterNoReference")}</span>
          </span>
          <span className="flex flex-wrap justify-end gap-1">
            {reference !== null && (
              <Button data-testid="mix-master-pick-reference" disabled={locked} size="sm" variant="ghost" onClick={reference.pick}>
                {t("bootstrap.mixMasterPickReference")}
              </Button>
            )}
            {reference !== null && reference.toggle !== null && (
              <Button data-testid="mix-master-play-reference" size="sm" variant="ghost" onClick={reference.toggle}>
                {reference.playing ? t("bootstrap.mixMasterStopReference") : t("bootstrap.mixMasterPlayReference")}
              </Button>
            )}
            {reference !== null && reference.remeasure !== null && (
              <Button data-testid="mix-master-remeasure-reference" disabled={locked} size="sm" variant="ghost" onClick={reference.remeasure}>
                {t("bootstrap.mixMasterRemeasureReference")}
              </Button>
            )}
            {master.reference !== null && (
              <Button
                data-testid="mix-master-clear-reference"
                disabled={locked}
                size="sm"
                variant="ghost"
                onClick={() => onApply(MixDrawerCommands.setMasterParam("reference", "off"))}
              >
                {t("bootstrap.mixMasterClearReference")}
              </Button>
            )}
          </span>
          {master.reference !== null && reference !== null && reference.toggle === null && (
            <span className="text-[11px] text-warning" data-testid="mix-master-reference-missing">{t("bootstrap.mixMasterReferenceMissing")}</span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Select disabled={locked} value={master.glue} onValueChange={(glue) => onApply(MixDrawerCommands.setMasterParam("glue", glue))}>
            <SelectTrigger aria-label={t("bootstrap.mixMasterGlue")} className="w-full" data-testid="mix-master-glue" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MIX_DRAWER_GLUES.map((glue) => <SelectItem key={glue} value={glue}>{t(`bootstrap.mixMasterGlues.${glue}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select disabled={locked} value={master.monoBelowHz === null ? "off" : String(master.monoBelowHz)} onValueChange={(mono) => onApply(MixDrawerCommands.setMasterParam("mono", mono))}>
            <SelectTrigger aria-label={t("bootstrap.mixMasterMono")} className="w-full" data-testid="mix-master-mono" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MIX_DRAWER_MONO_CHOICES.map((mono) => (
                <SelectItem key={mono} value={mono}>{mono === "off" ? t("bootstrap.mixMasterMonoOff") : t("bootstrap.mixMasterMonoBelow", { hz: mono })}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <ValueSlider
          ariaLabel={t("bootstrap.mixMasterWidth")}
          disabled={locked}
          format={(value) => value.toFixed(2)}
          label={t("bootstrap.mixMasterWidth")}
          max={MIX_DRAWER_WIDTH_RANGE[1]}
          min={MIX_DRAWER_WIDTH_RANGE[0]}
          step={0.05}
          value={master.width}
          onCommit={(value) => onApply(MixDrawerCommands.setMasterParam("width", String(value)))}
        />
        <span className="flex items-center justify-between gap-2">
          <span>{t("bootstrap.mixMasterClip")}</span>
          <Switch
            aria-label={t("bootstrap.mixMasterClip")}
            checked={master.clip}
            data-testid="mix-master-clip"
            disabled={locked}
            size="sm"
            onCheckedChange={(on) => onApply(MixDrawerCommands.setMasterParam("clip", on ? "on" : "off"))}
          />
        </span>
      </PopoverContent>
    </Popover>
  );
}
