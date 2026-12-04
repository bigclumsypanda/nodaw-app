import { Cpu } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useEngineLoad } from "@/Views/Hooks/Song/useEngineLoad";
import { cn } from "@/Views/Lib/Cn/cn";
import type { CpuMeterPartProps } from "@/Views/Models/Song/Interfaces/CpuMeterPartProps";
import { CpuMeterReading } from "@/Views/Models/Song/Models/CpuMeterReading";

export function CpuMeterLabel({ telemetry, app }: CpuMeterPartProps)
{
  const { t } = useTranslation("home");
  const reading = CpuMeterReading.of(useEngineLoad(telemetry).load, app);

  if (reading === null) {
    return null;
  }

  return (
    <span className={cn("flex items-center gap-1", { ok: "", warning: "text-warning", critical: "text-destructive" }[reading.level])} data-testid="cpu-meter">
      <Cpu aria-hidden="true" className="size-3" />
      {t("bootstrap.cpuLoad", { average: Math.round(reading.value), peak: Math.round(reading.peak) })}
    </span>
  );
}
