import { useCallback, useEffect, useSyncExternalStore } from "react";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { useAppCpu } from "@/Views/Hooks/Song/useAppCpu";
import { useCpuHistory } from "@/Views/Hooks/Song/useCpuHistory";
import { CPU_METER_WARNING } from "@/Views/Models/Song/Config/EngineLoadConfig";
import { STATUS_CARD_CLASS } from "@/Views/Models/Song/Config/StatusCardConfig";
import type { CpuMeterProps } from "@/Views/Models/Song/Interfaces/CpuMeterProps";
import { useTips } from "@/Views/Providers/Tips/tips-context";

import { CpuMeterDetails } from "./CpuMeterDetails";
import { CpuMeterLabel } from "./CpuMeterLabel";

export function CpuMeter({ telemetry, trackIds, usage }: CpuMeterProps)
{
  const app = useAppCpu(usage);
  const history = useCpuHistory(telemetry, app);
  const tips = useTips();
  const latest = history.at(-1) ?? 0;
  const signal = tips?.signal;

  useEffect(() => {
    if (latest >= CPU_METER_WARNING) {
      signal?.({ kind: "heavyLoad" });
    }
  }, [latest, signal]);

  const playing = useSyncExternalStore(useCallback((listener: () => void) => telemetry.subscribeLoad(listener), [telemetry]), () => telemetry.loadView().load !== null);

  if (!playing && app.now === null) {
    return null;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="flex shrink-0 items-center rounded-sm px-1 tabular-nums transition-colors hover:bg-accent hover:text-foreground"
            data-tip-anchor="cpu-meter"
            type="button"
            onClick={() => tips?.openSetting("playback-quality")}
          >
            <CpuMeterLabel app={app} telemetry={telemetry} />
          </button>
        </TooltipTrigger>
        <TooltipContent hideArrow className={STATUS_CARD_CLASS} data-testid="cpu-meter-details" sideOffset={8}>
          <CpuMeterDetails app={app} history={history} telemetry={telemetry} trackIds={trackIds} />
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
