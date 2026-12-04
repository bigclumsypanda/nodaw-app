import { useTranslation } from "react-i18next";

import { StudioSetupPlanner } from "@/Application/Content/Models/StudioSetupPlanner";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import { STUDIO_SETUP_PRESETS } from "@/Views/Models/Content/Config/StudioSetupConfig";
import type { StudioSetupPresetPickerProps } from "@/Views/Models/Content/Interfaces/StudioSetupPresetPickerProps";

export function StudioSetupPresetPicker({ items, preset, onPresetChange }: StudioSetupPresetPickerProps)
{
  const { t } = useTranslation("content");

  const choose = (value: string): void => {
    const choice = STUDIO_SETUP_PRESETS.find((entry) => entry === value);

    if (choice !== undefined) {
      onPresetChange(choice);
    }
  };

  return (
    <ToggleGroup
      aria-label={t("studioSetup.presetLabel")}
      className="grid w-full grid-cols-1 items-stretch gap-3 md:grid-cols-3"
      type="single"
      value={preset === "custom" ? "" : preset}
      onValueChange={choose}
    >
      {STUDIO_SETUP_PRESETS.map((choice) => {
        const totals = StudioSetupPlanner.totals(items, StudioSetupPlanner.selection(items, choice));

        return (
          <ToggleGroupItem
            key={choice}
            className="flex h-auto flex-col items-start justify-start gap-1 rounded-xl border bg-card px-4 py-3.5 text-left whitespace-normal shadow-xs hover:bg-accent/40 data-[state=on]:border-primary data-[state=on]:bg-primary/5 data-[state=on]:ring-1 data-[state=on]:ring-primary/40"
            data-testid={`studio-setup-preset-${choice}`}
            disabled={totals.count === 0}
            value={choice}
          >
            <span className="text-base font-semibold text-foreground">{t(`studioSetup.preset.${choice}.title`)}</span>
            <span className="text-sm font-normal text-muted-foreground">{t(`studioSetup.preset.${choice}.hint`)}</span>
            <span className="mt-1 text-xs font-normal text-muted-foreground tabular-nums">
              {t("studioSetup.presetTotals", { count: totals.count, size: ByteSizeLabel.format(totals.downloadBytes) })}
            </span>
          </ToggleGroupItem>
        );
      })}
    </ToggleGroup>
  );
}
