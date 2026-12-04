import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import type { TakeAnalysis } from "@/Domain/Music/Takes/Interfaces/TakeAnalysis";
import { TakeContourLine } from "@/Domain/Music/Takes/Models/TakeContourLine";
import { VoiceContour } from "@/Views/Components/App/VoiceContour";

export function TakeVoiceStrip({ analysis, position, onPlay }: { readonly analysis: TakeAnalysis; readonly position: number; readonly onPlay: (seconds: number) => void })
{
  const { t } = useTranslation("home");
  const duration = analysis.durationSeconds;
  const segments = useMemo(() => TakeContourLine.segments(analysis, { start: 0, end: duration }, (seconds) => seconds), [analysis, duration]);

  if (segments.length === 0 || duration <= 0) {
    return null;
  }

  return (
    <button
      aria-label={t("files.take.voice")}
      className="relative h-10 w-full overflow-hidden rounded-md border bg-muted/30 text-primary transition-colors hover:border-primary/40 hover:bg-muted/60"
      data-testid="take-voice"
      title={t("files.take.voice")}
      type="button"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();

        onPlay(box.width > 0 ? ((event.clientX - box.left) / box.width) * duration : 0);
      }}
    >
      <VoiceContour className="inset-y-1.5" segments={segments} />
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-foreground/50" style={{ left: `${Math.min(100, (position / duration) * 100)}%` }} />
    </button>
  );
}
