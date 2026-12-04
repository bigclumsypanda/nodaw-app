import { useTranslation } from "react-i18next";

import { STUTTER_RATES } from "@/Application/Audio/Config/SoundShapingConfig";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import type { MixCharacterSectionProps } from "@/Views/Models/Song/Interfaces/MixCharacterSectionProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { ClipParamSlider } from "./ClipParamSlider";
import { MixAutomatedMark } from "./MixAutomatedMark";

const STUTTER_MODES = ["gate", "repeat"] as const;

export function MixCharacterSection({ character, stutter, onChange, onStutter }: MixCharacterSectionProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();

  return (
    <section className="flex flex-col gap-1 [&_label>span:first-child]:w-14" data-testid="mix-character">
      <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.mixCharacter")}</span>
      {character.map((control) => (
        <div key={control.param} className="flex flex-col gap-1">
          <div className="flex items-center gap-2 [&>*:first-child]:flex-1">
            <ClipParamSlider label={t(`bootstrap.mixCharacterParams.${control.param}`)} name={control.param} value={control.value} onCommit={(value) => onChange(control.param, value)} />
            <MixAutomatedMark sections={control.automatedIn} testId={`mix-automated-${control.param}`} />
          </div>
          {control.param === "stutter" && (
            <div className="flex items-center gap-2" data-testid="mix-stutter-options">
              <Select disabled={locked} value={stutter.rate} onValueChange={(value) => onStutter("stutter.rate", value)}>
                <SelectTrigger aria-label={t("bootstrap.mixStutterRate")} className="h-7 flex-1 text-xs" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...STUTTER_RATES].map((rate) => <SelectItem key={rate} value={rate}>{rate}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select disabled={locked} value={stutter.mode} onValueChange={(value) => onStutter("stutter.mode", value)}>
                <SelectTrigger aria-label={t("bootstrap.mixStutterMode")} className="h-7 flex-1 text-xs" size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STUTTER_MODES.map((mode) => <SelectItem key={mode} value={mode}>{t(`bootstrap.mixStutterModes.${mode}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
