import { LayoutGrid } from "lucide-react";
import { useTranslation } from "react-i18next";

import { FAMILY_INSTRUMENTS, INSTRUMENT_FAMILIES } from "@/Application/Instruments/Config/InstrumentsConfig";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { useInstrumentLabels } from "@/Views/Hooks/Instruments/useInstrumentLabels";
import { TOGGLE_CHIP_CLASS } from "@/Views/Models/Instruments/Config/InstrumentChipStyles";
import type { InstrumentFamilyFilterProps } from "@/Views/Models/Instruments/Interfaces/InstrumentFamilyFilterProps";

import { InstrumentIcon } from "./InstrumentIcon";

export function InstrumentFamilyFilter({ families, total, value, onChange, label, testId }: InstrumentFamilyFilterProps)
{
  const { t } = useTranslation("instruments");
  const labels = useInstrumentLabels();

  return (
    <ToggleGroup
      aria-label={label}
      className="flex-wrap"
      data-testid={testId}
      size="sm"
      spacing={1.5}
      type="single"
      value={value}
      variant="outline"
      onValueChange={(next) => onChange(INSTRUMENT_FAMILIES.find((family) => family === next) ?? "all")}
    >
      <ToggleGroupItem className={TOGGLE_CHIP_CLASS} data-testid={`${testId}-all`} value="all">
        <LayoutGrid aria-hidden="true" className="size-3.5" />
        {t("all")}
        <span className="text-muted-foreground tabular-nums">{total}</span>
      </ToggleGroupItem>
      {families.map(({ family, count }) => (
        <ToggleGroupItem key={family} className={TOGGLE_CHIP_CLASS} data-testid={`${testId}-${family}`} value={family}>
          <InstrumentIcon className="size-3.5" instrument={FAMILY_INSTRUMENTS[family]} />
          {labels.family(family)}
          <span className="text-muted-foreground tabular-nums">{count}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
