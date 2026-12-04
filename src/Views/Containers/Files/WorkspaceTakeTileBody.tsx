import { AudioLines } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { Badge } from "@/Views/Components/Ui/badge";
import { useModelObtainable } from "@/Views/Hooks/Content/useModelObtainable";
import { useTakeAnalysisState } from "@/Views/Hooks/Files/useTakeAnalysisState";
import { useTakePeaks } from "@/Views/Hooks/Files/useTakePeaks";
import { cn } from "@/Views/Lib/Cn/cn";
import type { WorkspaceTakeServices } from "@/Views/Models/Files/Interfaces/WorkspaceTakeServices";
import { TakeStatusLabels } from "@/Views/Models/Files/Models/TakeStatusLabels";

const TILE_POINTS = 48;

export function WorkspaceTakeTileBody({ file, takes }: { readonly file: WorkspaceFile; readonly takes: WorkspaceTakeServices })
{
  const { t } = useTranslation("home");
  const state = useTakeAnalysisState(takes.analyses, file.sha256);
  const peaks = useTakePeaks(takes.audio, file.sha256, TILE_POINTS);
  const label = TakeStatusLabels.of(state);
  const analysable = useModelObtainable("music-analysis");
  const quiet = state.status.state === "unavailable" && !analysable;
  const minutes = peaks === null ? null : `${Math.floor(peaks.seconds / 60)}:${String(Math.round(peaks.seconds % 60)).padStart(2, "0")}`;
  let waveform = <AudioLines aria-hidden="true" className="size-9 text-muted-foreground" strokeWidth={1.5} />;

  if (peaks !== null) {
    waveform = (
      <svg aria-hidden="true" className="h-1/2 w-[85%] text-primary/70" preserveAspectRatio="none" viewBox={`0 0 ${peaks.peaks.length} 2`}>
        {peaks.peaks.map((peak, index) => <rect key={index} fill="currentColor" height={Math.max(0.04, 2 * peak)} width={0.6} x={index + 0.2} y={1 - Math.max(0.02, peak)} />)}
      </svg>
    );
  }

  return (
    <>
      {waveform}
      {!quiet && (
        <Badge
          className={cn("absolute top-1 left-1 h-4 rounded-sm px-1 text-[9px] font-medium", label.attention && "text-warning")}
          data-testid={`take-status-${file.id}`}
          variant={label.attention ? "outline" : "secondary"}
        >
          {t(label.key, label.values)}
        </Badge>
      )}
      {minutes !== null && <span className="absolute bottom-1 left-1 text-[9px] leading-4 text-muted-foreground tabular-nums">{minutes}</span>}
    </>
  );
}
