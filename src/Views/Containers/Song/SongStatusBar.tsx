import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import type { SongStatusBarProps } from "@/Views/Models/Song/Interfaces/SongStatusBarProps";

import { AppMemoryChip } from "./AppMemoryChip";
import { CpuMeter } from "./CpuMeter";
import { MissingPackActions } from "./MissingPackActions";
import { MissingPluginActions } from "./MissingPluginActions";
import { RenderAheadCacheChip } from "./RenderAheadCacheChip";
import { RenderAheadChip } from "./RenderAheadChip";

export function SongStatusBar({ status, warnings, telemetry, trackIds, memory, onSelectTrack }: SongStatusBarProps)
{
  const { t } = useTranslation("home");
  let statusLine = t("bootstrap.transportConnecting");
  let statusTone = "bg-muted-foreground/50";

  if (status !== null && status.state === "error") {
    statusLine = status.detail;
    statusTone = "bg-destructive";
  } else if (status !== null && status.state === "reconnecting") {
    statusLine = t("bootstrap.transportReconnecting");
    statusTone = "animate-pulse bg-muted-foreground/50";
  } else if (status !== null && status.channel !== "") {
    const detail = status.state === "ready" || status.detail === "" ? "" : ` · ${status.detail}`;

    statusLine = `${status.channel} · ${status.sampleRate} Hz · ${status.bufferFrames} ${t("bootstrap.transportFrames")} · ${t("bootstrap.transportXruns")}: ${status.xruns}${detail}`;
    statusTone = "bg-success";
  }

  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 border-t bg-card px-3 text-[11px] text-muted-foreground" aria-label={t("bootstrap.transportStatus")}>
      <span className="flex min-w-0 items-center gap-1.5" data-testid="transport-status">
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", statusTone)} />
        <span className="truncate">{statusLine}</span>
      </span>
      <CpuMeter telemetry={telemetry} trackIds={trackIds} {...(memory === undefined ? {} : { usage: memory })} />
      {memory !== undefined && <AppMemoryChip memory={memory} />}
      <RenderAheadCacheChip />
      <RenderAheadChip />
      {warnings.length > 0 && (
        <span className="ml-auto flex min-w-0 items-center gap-2">
          <span className="flex min-w-0 items-center gap-1.5 text-warning" data-testid="transport-warnings" title={warnings.map((warning) => warning.message).join("\n")}>
            <TriangleAlert aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">{warnings.map((warning) => warning.message).join(" ")}</span>
          </span>
          <MissingPackActions warnings={warnings} />
          <MissingPluginActions warnings={warnings} {...(onSelectTrack === undefined ? {} : { onSelectTrack })} />
        </span>
      )}
    </footer>
  );
}
