import { useTranslation } from "react-i18next";

import { usePlaybackPosition } from "@/Views/Hooks/Song/usePlaybackPosition";
import { DurationLabel } from "@/Views/Lib/Format/DurationLabel";
import { ENGINE_FRAMES_PER_MS } from "@/Views/Models/Song/Config/PlaybackTelemetryConfig";
import type { SongPlayProgressProps } from "@/Views/Models/Song/Interfaces/SongPlayProgressProps";

export function SongPlayProgress({ telemetry, durationSeconds }: SongPlayProgressProps)
{
  const { t } = useTranslation("home");
  const seconds = usePlaybackPosition(telemetry) / (ENGINE_FRAMES_PER_MS * 1_000);
  const ratio = durationSeconds > 0 ? Math.min(1, seconds / durationSeconds) : 0;

  return (
    <div className="flex items-center gap-2" data-testid="song-play-progress">
      <div
        aria-label={t("songs.progress")}
        aria-valuemax={Math.round(durationSeconds)}
        aria-valuemin={0}
        aria-valuenow={Math.round(seconds)}
        className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
        role="progressbar"
      >
        <div className="h-full rounded-full bg-primary transition-[width] duration-100 ease-linear" style={{ width: `${ratio * 100}%` }} />
      </div>
      <span className="text-[11px] text-muted-foreground tabular-nums">{DurationLabel.format(seconds)}</span>
    </div>
  );
}
