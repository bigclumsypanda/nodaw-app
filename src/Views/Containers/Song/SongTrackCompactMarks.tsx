import { ChartSpline, Wand2 } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "react-i18next";

import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { useEffectsFocus } from "@/Views/Hooks/Song/useEffectsFocus";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";

export const SongTrackCompactMarks = memo(function SongTrackCompactMarks({ track, effects, automated, focus }: {
  readonly track: string;
  readonly effects: readonly FxSlotDef[];
  readonly automated: number;
  readonly focus: SongEffectsFocus;
}) {
  const { t } = useTranslation("home");
  const open = useEffectsFocus(focus);
  const on = effects.filter((slot) => !slot.bypass).length;
  const count = on === effects.length ? `${on}` : `${on}/${effects.length}`;

  return (
    <>
      {effects.length > 0 && (
        <button
          aria-label={t("bootstrap.boardCompactEffects", { track, on, total: effects.length })}
          className={cn(
            "flex h-5 shrink-0 items-center gap-0.5 rounded bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            open?.target === track && "bg-primary/10 text-foreground",
          )}
          data-testid={`song-track-compact-effects-${track}`}
          title={t("bootstrap.boardCompactEffects", { track, on, total: effects.length })}
          type="button"
          onClick={() => focus.show(track, -1)}
        >
          <Wand2 aria-hidden="true" className="size-3" />
          {count}
        </button>
      )}
      {automated > 0 && (
        <span
          aria-label={t("bootstrap.boardCompactAutomation", { count: automated })}
          className="flex h-5 shrink-0 items-center gap-0.5 rounded bg-muted px-1.5 text-[11px] font-medium text-muted-foreground tabular-nums"
          data-testid={`song-track-compact-automation-${track}`}
          role="img"
          title={t("bootstrap.boardCompactAutomation", { count: automated })}
        >
          <ChartSpline aria-hidden="true" className="size-3" />
          {automated}
        </span>
      )}
    </>
  );
});
