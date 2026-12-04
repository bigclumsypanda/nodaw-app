import { AudioWaveform, LifeBuoy, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import { WELCOME_TOUR_READY_SONGS } from "@/Views/Models/App/Config/WelcomeTourArtConfig";
import { WELCOME_TOUR_POP, WELCOME_TOUR_RISE } from "@/Views/Models/App/Config/WelcomeTourMotionConfig";

const BADGE = "inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px] text-muted-foreground";

export function WelcomeTourReadyArt()
{
  const { t } = useTranslation("onboarding");

  return (
    <div className="flex animate-in flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm duration-500 ease-out fill-mode-both fade-in zoom-in-95" style={{ animationDelay: "150ms" }}>
      <div className="flex items-center gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg bg-chart-3/15 text-chart-3", WELCOME_TOUR_POP)} style={{ animationDelay: "350ms" }}>
          <AudioWaveform aria-hidden="true" className="size-4.5" />
        </span>
        <span className={cn("flex min-w-0 flex-col", WELCOME_TOUR_RISE)} style={{ animationDelay: "420ms" }}>
          <span className="truncate text-sm font-semibold">{t("slides.ready.art.project")}</span>
          <span className="text-[11px] text-muted-foreground">{t("slides.ready.art.songs")}</span>
        </span>
      </div>
      <div className="flex flex-col gap-2">
        {WELCOME_TOUR_READY_SONGS.map((song, row) => (
          <div key={song.key} className="grid grid-cols-[6.5rem_1fr] items-center gap-3">
            <span className={cn("truncate text-xs", WELCOME_TOUR_RISE)} style={{ animationDelay: `${600 + row * 220}ms` }}>{t(`slides.ready.art.${song.key}`)}</span>
            <span className="flex h-2 gap-0.5">
              {song.sections.map((section, index) => (
                <span key={index} className={cn("nodaw-grow-x rounded-full", section.tone)} style={{ flexGrow: section.bars, animationDelay: `${680 + row * 220 + index * 90}ms` }} />
              ))}
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-1.5">
        <span className={cn(BADGE, WELCOME_TOUR_POP)} style={{ animationDelay: "1450ms" }}>
          <Undo2 aria-hidden="true" className="size-3" />
          {t("slides.ready.art.undo")}
        </span>
        <span className={cn(BADGE, WELCOME_TOUR_POP)} style={{ animationDelay: "1600ms" }}>
          <LifeBuoy aria-hidden="true" className="size-3" />
          {t("slides.ready.art.recovery")}
        </span>
      </div>
    </div>
  );
}
