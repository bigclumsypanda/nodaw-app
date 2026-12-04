import { useTranslation } from "react-i18next";

import { usePlaybackPosition } from "@/Views/Hooks/Song/usePlaybackPosition";
import { SONG_BOARD_TRACK_HEADER_WIDTH } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import type { SongSeekRulerProps } from "@/Views/Models/Song/Interfaces/SongSeekRulerProps";
import { SongPositionFormat } from "@/Views/Models/Song/Models/SongPositionFormat";

export function SongSeekRuler({ widths, bars, telemetry, frameFor, endFrame, handlers }: SongSeekRulerProps)
{
  const { t } = useTranslation("home");
  const frame = frameFor(usePlaybackPosition(telemetry));

  return (
    <div className="flex h-4 border-b border-lane-grid">
      <div style={{ width: SONG_BOARD_TRACK_HEADER_WIDTH }} aria-hidden="true" className="sticky left-0 z-30 shrink-0 border-r bg-card" />
      <div
        aria-label={t("bootstrap.boardSeek")}
        aria-valuemax={endFrame}
        aria-valuemin={0}
        aria-valuenow={Math.round(frame)}
        aria-valuetext={SongPositionFormat.format(frame)}
        className="flex cursor-pointer touch-none outline-none hover:bg-accent/40 focus-visible:bg-accent/40 data-drag-active:bg-primary/15"
        data-testid="song-seek-ruler"
        role="slider"
        tabIndex={0}
        {...handlers}
      >
        {widths.map((width, index) => (
          <span
            key={index}
            aria-hidden="true"
            className="h-full shrink-0 border-r border-lane-grid bg-bottom bg-repeat-x"
            style={{
              width: `${width}px`,
              backgroundImage: "linear-gradient(to right, var(--lane-grid) 1px, transparent 1px)",
              backgroundSize: `${width / Math.max(bars[index] ?? 1, 1)}px 40%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}
