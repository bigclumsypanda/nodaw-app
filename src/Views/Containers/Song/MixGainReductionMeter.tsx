import { useTranslation } from "react-i18next";

import { useGainReduction } from "@/Views/Hooks/Song/useGainReduction";
import type { MixGainReductionMeterProps } from "@/Views/Models/Song/Interfaces/MixGainReductionMeterProps";

export function MixGainReductionMeter({ telemetry, meterSlot }: MixGainReductionMeterProps)
{
  const { t } = useTranslation("home");
  const reduction = useGainReduction(telemetry, meterSlot);
  const percent = Math.min(100, (reduction / 24) * 100);

  return (
    <div className="flex w-full flex-col gap-1" data-testid="mix-fx-gain-reduction">
      <span className="flex justify-between text-[11px] text-muted-foreground">
        <span>{t("bootstrap.fx.gainReduction")}</span>
        <span className="tabular-nums">{t("bootstrap.fx.gainReductionValue", { value: (-reduction).toFixed(1) })}</span>
      </span>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full bg-warning transition-[width] duration-75" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
