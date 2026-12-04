import { useTranslation } from "react-i18next";

import { Input } from "@/Views/Components/Ui/input";
import type { SoundFmOperatorRowProps } from "@/Views/Models/Song/Interfaces/SoundFmOperatorRowProps";
import { SoundFmFields } from "@/Views/Models/Song/Models/SoundFmFields";

export function SoundFmOperatorRow({ number, operator, editable, onChange }: SoundFmOperatorRowProps)
{
  const { t } = useTranslation("home");
  const label = (field: string): string => t("bootstrap.soundFmField", { number, field: t(`bootstrap.${field}`) });

  const numberField = (field: string, value: number, low: number, high: number, write: (parsed: number) => Partial<typeof operator>) => (
    <Input
      key={`${field}:${value}`}
      aria-label={label(field)}
      className="h-7 px-1.5 text-center font-mono text-xs"
      data-testid={`sound-fm-op${number}-${field}`}
      defaultValue={value}
      disabled={!editable}
      inputMode="numeric"
      onBlur={(event) => {
        const parsed = SoundFmFields.integer(event.target.value, low, high, value);

        if (parsed !== value) {
          onChange({ ...operator, ...write(parsed) });
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
    />
  );

  const envelopeField = (field: "soundFmRates" | "soundFmLevels", values: readonly [number, number, number, number]) => (
    <Input
      key={`${field}:${values.join(",")}`}
      aria-label={label(field)}
      className="h-7 px-1.5 font-mono text-xs"
      data-testid={`sound-fm-op${number}-${field}`}
      defaultValue={values.join(",")}
      disabled={!editable}
      onBlur={(event) => {
        const parsed = SoundFmFields.quad(event.target.value, values);

        if (parsed.join(",") !== values.join(",")) {
          const envelope = field === "soundFmRates" ? { ...operator.envelope, rates: parsed } : { ...operator.envelope, levels: parsed };

          onChange({ ...operator, envelope });
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.currentTarget.blur();
        }
      }}
    />
  );

  return (
    <div className="grid grid-cols-[2.5rem_repeat(6,minmax(0,1fr))] items-center gap-1" data-testid={`sound-fm-op${number}`}>
      <span className="text-xs text-muted-foreground">{t("bootstrap.soundFmOperator", { number })}</span>
      {numberField("soundFmCoarse", operator.coarse, 0, 31, (coarse) => ({ coarse }))}
      {numberField("soundFmFine", operator.fine, 0, 99, (fine) => ({ fine }))}
      {numberField("soundFmDetune", operator.detune, -7, 7, (detune) => ({ detune }))}
      {numberField("soundFmLevel", operator.level, 0, 99, (level) => ({ level }))}
      <span className="col-span-2">{numberField("soundFmVelocity", operator.velocitySensitivity, 0, 7, (velocitySensitivity) => ({ velocitySensitivity }))}</span>
      <span />
      <span className="col-span-3">{envelopeField("soundFmRates", operator.envelope.rates)}</span>
      <span className="col-span-3">{envelopeField("soundFmLevels", operator.envelope.levels)}</span>
    </div>
  );
}
