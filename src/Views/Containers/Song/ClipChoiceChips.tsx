import { useTranslation } from "react-i18next";

import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { CLIP_PARAM_DEFAULT } from "@/Views/Models/Song/Config/ClipStyleConfig";
import { SOUND_CHIP_CLASS } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import type { ClipChoiceChipsProps } from "@/Views/Models/Song/Interfaces/ClipChoiceChipsProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

export function ClipChoiceChips({ entry, label, onChoose }: ClipChoiceChipsProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const removable = entry.removable === true;
  const value = removable && !entry.written ? CLIP_PARAM_DEFAULT : String(entry.value);
  const fallbackLabel = entry.fallback === "" ? t("bootstrap.clipParamDefaultNone") : t("bootstrap.clipParamDefault", { value: entry.fallback });

  return (
    <ToggleGroup
      aria-label={label}
      className="flex w-full flex-wrap justify-start"
      data-testid={`clip-param-${entry.name}`}
      disabled={locked}
      size="sm"
      spacing={1}
      type="single"
      value={value}
      onValueChange={(next) => next !== "" && onChoose(next)}
    >
      {removable && (
        <ToggleGroupItem className={SOUND_CHIP_CLASS} value={CLIP_PARAM_DEFAULT}>
          {fallbackLabel}
        </ToggleGroupItem>
      )}
      {entry.options.map((option) => (
        <ToggleGroupItem key={option} className={SOUND_CHIP_CLASS} value={option}>
          {option}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
