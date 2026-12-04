import { MemoryStick } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { AppUsagePort } from "@/Application/Ports/Interfaces/AppUsagePort";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { useAppMemory } from "@/Views/Hooks/Song/useAppMemory";
import { cn } from "@/Views/Lib/Cn/cn";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import { MEMORY_CRITICAL_SHARE, MEMORY_HISTORY_LENGTH, MEMORY_WARNING_SHARE } from "@/Views/Models/Song/Config/EngineLoadConfig";
import { STATUS_CARD_CLASS, STATUS_LEVEL_TEXT } from "@/Views/Models/Song/Config/StatusCardConfig";

import { StatusShareRow } from "./StatusShareRow";
import { StatusSparkline } from "./StatusSparkline";

function percent(share: number): string
{
  const value = share * 100;

  return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

function memoryLevel(used: number | null): "ok" | "warning" | "critical"
{
  if (used === null || used < MEMORY_WARNING_SHARE) {
    return "ok";
  }

  return used < MEMORY_CRITICAL_SHARE ? "warning" : "critical";
}

export function AppMemoryChip({ memory }: { readonly memory: Pick<AppUsagePort, "getMemoryUsage" | "getSystemMemory"> })
{
  const { t } = useTranslation("home");
  const { bytes, history, system } = useAppMemory(memory);

  if (bytes === null) {
    return null;
  }

  const used = system === null ? null : (system.total - system.available) / system.total;
  const level = memoryLevel(used);
  const peak = Math.max(bytes, ...history);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn("flex shrink-0 items-center gap-1 tabular-nums", { ok: "", warning: "text-warning", critical: "text-destructive" }[level])} data-testid="app-memory">
            <MemoryStick aria-hidden="true" className="size-3" />
            {t("bootstrap.memory", { size: ByteSizeLabel.format(bytes) })}
          </span>
        </TooltipTrigger>
        <TooltipContent hideArrow className={STATUS_CARD_CLASS} data-testid="app-memory-details" sideOffset={8}>
          <div className="flex flex-col gap-2">
            <div className={cn("flex flex-col gap-1", STATUS_LEVEL_TEXT[level])}>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xl font-semibold whitespace-nowrap tabular-nums">{ByteSizeLabel.format(bytes)}</span>
                <span className="text-right text-muted-foreground tabular-nums">{t("bootstrap.memoryPeak", { size: ByteSizeLabel.format(peak) })}</span>
              </div>
              <StatusSparkline length={MEMORY_HISTORY_LENGTH} top={peak * 1.25} values={history} />
            </div>
            {system !== null && used !== null && (
              <div className="flex flex-col gap-1">
                <StatusShareRow figure={percent(bytes / system.total)} label={t("bootstrap.memoryApp")} share={bytes / system.total} />
                <StatusShareRow
                  figure={percent(used)}
                  label={t("bootstrap.memoryComputer")}
                  share={used}
                  tone={{ ok: "bg-primary", warning: "bg-warning", critical: "bg-destructive" }[level]}
                />
              </div>
            )}
            {level !== "ok" && <span className="text-warning">{t("bootstrap.memoryLow")}</span>}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
