import { Drama, Music, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { CLIP_DRAWER_INHERITED_ARTICULATION } from "@/Views/Models/Song/Config/ClipDrawerConfig";
import { CLIP_PARAM_ICONS, CLIP_STYLE_ICONS } from "@/Views/Models/Song/Config/ClipPlayConfig";
import { CLIP_PARAM_DEFAULT, CLIP_STYLE_NONE } from "@/Views/Models/Song/Config/ClipStyleConfig";
import { SOUND_CHIP_CLASS } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import type { ClipPlayPanelProps } from "@/Views/Models/Song/Interfaces/ClipPlayPanelProps";
import { ClipStyleModel } from "@/Views/Models/Song/Models/ClipStyleModel";
import { ClipStylePattern } from "@/Views/Models/Song/Models/ClipStylePattern";
import type { ClipParamControl } from "@/Views/Models/Song/Types/ClipParamControl";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { ClipChoiceChips } from "./ClipChoiceChips";
import { ClipParamSlider } from "./ClipParamSlider";
import { DrawerGroup } from "./DrawerGroup";

export function ClipPlayPanel({ view, onChange, articulations, articulation, onArticulation }: ClipPlayPanelProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const noStyle = view?.kind === "chord" ? "block" : "written";
  const shownStyle = view?.style ?? noStyle;

  const selectStyle = (next: string): void => {
    if (view === null || next === "") {
      return;
    }

    const style = next === CLIP_STYLE_NONE ? null : next;
    const stale = ClipStyleModel.styleParamNames();
    const pattern = view.kind === "chord" ? ClipStylePattern.convert(view.pattern, style, "travis") : null;

    onChange(style === null ? {} : { style }, style === null ? ["style", ...stale] : stale, pattern ?? undefined);
  };

  const choose = (entry: ClipParamControl, value: string): void => {
    if (entry.name === "pick") {
      if (value !== "custom") {
        onChange({}, ["pick"], ClipStylePattern.pickPattern(value));
      }

      return;
    }

    onChange(value === CLIP_PARAM_DEFAULT ? {} : { [entry.name]: value }, value === CLIP_PARAM_DEFAULT ? [entry.name] : []);
  };

  const control = (entry: ClipParamControl) => {
    const label = t(`bootstrap.clipParam.${entry.labelKey}`);
    const Icon = CLIP_PARAM_ICONS[entry.labelKey] ?? SlidersHorizontal;

    return (
      <div key={entry.name} className="flex flex-col gap-1">
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Icon aria-hidden="true" className="size-3.5" />
          {label}
        </span>
        {entry.kind === "choice" && <ClipChoiceChips entry={entry} label={label} onChoose={(value) => choose(entry, value)} />}
        {entry.kind !== "choice" && <ClipParamSlider label={label} name={entry.name} value={Number(entry.value)} onCommit={(value) => onChange({ [entry.name]: value }, [])} />}
      </div>
    );
  };

  const styles = view === null || view.styles.length === 0 ? [] : [noStyle, ...view.styles];

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(19rem,1fr))] items-start gap-x-6 gap-y-4" data-testid="clip-style">
      {styles.length > 0 && view !== null && (
        <DrawerGroup className="border-t-0 pt-0" hint={t(`bootstrap.clipStyleHint.${shownStyle}`)} icon={Music} testId="clip-style-group" title={t("bootstrap.clipStyle")}>
          <ToggleGroup
            aria-label={t("bootstrap.clipStyle")}
            className="flex w-full flex-wrap justify-start"
            data-testid="clip-style-select"
            disabled={locked}
            size="sm"
            spacing={1}
            type="single"
            value={view.style ?? CLIP_STYLE_NONE}
            onValueChange={selectStyle}
          >
            {styles.map((style) => {
              const Icon = CLIP_STYLE_ICONS[style] ?? Music;
              const value = style === noStyle ? CLIP_STYLE_NONE : style;

              return (
                <ToggleGroupItem key={style} className={SOUND_CHIP_CLASS} value={value}>
                  <Icon aria-hidden="true" className="size-3.5" />
                  {style === noStyle ? t(style === "block" ? "bootstrap.clipStyleBlock" : "bootstrap.clipStyleWritten") : t(`bootstrap.clipStyleName.${style}`)}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
          {view.controls.length > 0 && <div className="flex flex-col gap-3 pt-1">{view.controls.map(control)}</div>}
        </DrawerGroup>
      )}
      {view !== null && view.phrasing.length > 0 && (
        <DrawerGroup className="border-t-0 pt-0" hint={t("bootstrap.clipPhrasingHint")} icon={SlidersHorizontal} testId="clip-phrasing" title={t("bootstrap.clipPhrasing")}>
          <div className="flex flex-col gap-3">{view.phrasing.map(control)}</div>
        </DrawerGroup>
      )}
      {articulations !== null && (
        <DrawerGroup
          className="border-t-0 pt-0"
          hint={t("bootstrap.clipDrawerArticulationHint")}
          icon={Drama}
          testId="clip-articulation-group"
          title={t("bootstrap.clipDrawerArticulation")}
        >
          <ToggleGroup
            aria-label={t("bootstrap.clipDrawerArticulation")}
            className="flex w-full flex-wrap justify-start"
            data-testid="clip-articulation"
            disabled={locked}
            size="sm"
            spacing={1}
            type="single"
            value={articulation ?? CLIP_DRAWER_INHERITED_ARTICULATION}
            onValueChange={(next) => next !== "" && onArticulation(next)}
          >
            <ToggleGroupItem className={SOUND_CHIP_CLASS} value={CLIP_DRAWER_INHERITED_ARTICULATION}>
              {t("bootstrap.clipDrawerArticulationTrack", { name: articulations.trackDefault })}
            </ToggleGroupItem>
            {articulations.names.map((name) => (
              <ToggleGroupItem key={name} className={SOUND_CHIP_CLASS} value={name}>
                {name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </DrawerGroup>
      )}
    </div>
  );
}
