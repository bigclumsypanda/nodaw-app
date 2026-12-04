import { ArrowRight, AudioWaveform, FileMusic, MessageSquareText } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import { WELCOME_TOUR_SCORE_LINES, WELCOME_TOUR_WAVEFORM } from "@/Views/Models/App/Config/WelcomeTourArtConfig";
import { WELCOME_TOUR_RISE } from "@/Views/Models/App/Config/WelcomeTourMotionConfig";

import { WelcomeTourArtCard } from "./WelcomeTourArtCard";

const ARROW = "size-4 shrink-0 self-center text-muted-foreground animate-in fade-in slide-in-from-left-3 duration-500 ease-out fill-mode-both";

export function WelcomeTourWelcomeArt()
{
  const { t } = useTranslation("onboarding");

  return (
    <div className="flex items-stretch gap-2">
      <WelcomeTourArtCard caption={t("slides.welcome.art.describe")} delay={250} icon={MessageSquareText}>
        <p className={cn("rounded-lg rounded-bl-sm bg-primary px-2.5 py-1.5 text-[11px] leading-snug text-primary-foreground", WELCOME_TOUR_RISE)} style={{ animationDelay: "450ms" }}>
          {t("slides.welcome.art.describeSample")}
        </p>
      </WelcomeTourArtCard>
      <ArrowRight aria-hidden="true" className={ARROW} style={{ animationDelay: "700ms" }} />
      <WelcomeTourArtCard caption={t("slides.welcome.art.score")} delay={800} icon={FileMusic}>
        <div className="flex flex-col gap-0.5 font-mono text-[10px] leading-snug text-muted-foreground">
          {WELCOME_TOUR_SCORE_LINES.map((line, index) => (
            <span key={line} className="truncate animate-in fade-in slide-in-from-left-2 duration-300 ease-out fill-mode-both" style={{ animationDelay: `${1000 + index * 140}ms` }}>
              {line}
            </span>
          ))}
        </div>
      </WelcomeTourArtCard>
      <ArrowRight aria-hidden="true" className={ARROW} style={{ animationDelay: "1500ms" }} />
      <WelcomeTourArtCard caption={t("slides.welcome.art.play")} delay={1600} icon={AudioWaveform}>
        <div className="flex h-12 items-center gap-[2px] overflow-hidden">
          {WELCOME_TOUR_WAVEFORM.map((height, index) => (
            <span key={index} className="nodaw-grow-y w-1 shrink-0 rounded-full bg-chart-2" style={{ height: `${height}%`, animationDelay: `${1750 + index * 35}ms` }} />
          ))}
        </div>
      </WelcomeTourArtCard>
    </div>
  );
}
