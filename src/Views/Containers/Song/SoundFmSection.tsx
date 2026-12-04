import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/Views/Components/Ui/select";
import type { SoundFmSectionProps } from "@/Views/Models/Song/Interfaces/SoundFmSectionProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SoundFmOperatorRow } from "./SoundFmOperatorRow";

const ALGORITHMS = Array.from({ length: 32 }, (_, index) => index + 1);
const FEEDBACK = Array.from({ length: 8 }, (_, index) => index);

export function SoundFmSection({ view, onChange, onEdit }: SoundFmSectionProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const editable = view.source !== "preset";
  const writable = editable && !locked;
  const params = view.params;

  return (
    <section className="flex flex-col gap-1.5 border-t pt-2" data-testid="sound-fm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{t("bootstrap.soundFmTitle")}</span>
        <span className="text-xs text-muted-foreground">{t("bootstrap.soundFmAlgorithm")}</span>
        <Select disabled={!writable} value={String(params.algorithm)} onValueChange={(value) => onChange({ ...params, algorithm: Number(value) })}>
          <SelectTrigger aria-label={t("bootstrap.soundFmAlgorithm")} className="w-16" data-testid="sound-fm-algorithm" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ALGORITHMS.map((algorithm) => <SelectItem key={algorithm} value={String(algorithm)}>{algorithm}</SelectItem>)}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground">{t("bootstrap.soundFmFeedback")}</span>
        <Select disabled={!writable} value={String(params.feedback)} onValueChange={(value) => onChange({ ...params, feedback: Number(value) })}>
          <SelectTrigger aria-label={t("bootstrap.soundFmFeedback")} className="w-14" data-testid="sound-fm-feedback" size="sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FEEDBACK.map((feedback) => <SelectItem key={feedback} value={String(feedback)}>{feedback}</SelectItem>)}
          </SelectContent>
        </Select>
        {!editable && (
          <Button data-testid="sound-fm-edit" disabled={locked} size="sm" variant="outline" onClick={onEdit}>
            {t("bootstrap.soundFmEdit")}
          </Button>
        )}
      </div>
      {!editable && <span className="text-xs text-muted-foreground">{t("bootstrap.soundFmReadOnly")}</span>}
      <div className="grid grid-cols-[2.5rem_repeat(6,minmax(0,1fr))] gap-1 text-[11px] text-muted-foreground">
        <span />
        {["soundFmCoarse", "soundFmFine", "soundFmDetune", "soundFmLevel"].map((field) => <span key={field} className="truncate text-center">{t(`bootstrap.${field}`)}</span>)}
        <span className="col-span-2 truncate text-center">{t("bootstrap.soundFmVelocity")}</span>
        <span />
        <span className="col-span-3 truncate text-center">{t("bootstrap.soundFmRates")}</span>
        <span className="col-span-3 truncate text-center">{t("bootstrap.soundFmLevels")}</span>
      </div>
      {params.operators.map((operator, index) => (
        <SoundFmOperatorRow
          key={index}
          editable={writable}
          number={index + 1}
          operator={operator}
          onChange={(next) => onChange({ ...params, operators: params.operators.map((candidate, position) => (position === index ? next : candidate)) })}
        />
      ))}
    </section>
  );
}
