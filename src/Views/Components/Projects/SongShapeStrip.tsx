import { useTranslation } from "react-i18next";

import { cn } from "@/Views/Lib/Cn/cn";
import { SECTION_TINTS } from "@/Views/Models/Projects/Config/SectionTints";
import type { SongShapeStripProps } from "@/Views/Models/Projects/Interfaces/SongShapeStripProps";

export function SongShapeStrip({ form, size = "md", className }: SongShapeStripProps)
{
  const { t } = useTranslation("home");
  const sections = [...new Set(form.map((entry) => entry.section))];

  if (form.length === 0) {
    return <div aria-hidden="true" className={cn("w-full rounded-md border border-dashed", size === "sm" ? "h-2" : "h-7", className)} />;
  }

  return (
    <div aria-label={t("homePage.songShape")} className={cn("flex w-full gap-0.5 overflow-hidden rounded-md", size === "sm" ? "h-2" : "h-7", className)} data-testid="song-shape" role="img">
      {form.map((entry, index) => (
        <span
          key={`${entry.section}-${index}`}
          className={cn("@container flex min-w-0 items-center justify-center overflow-hidden", size === "md" && "rounded-[3px]", SECTION_TINTS[sections.indexOf(entry.section) % SECTION_TINTS.length])}
          style={{ flexGrow: entry.bars, flexBasis: 0 }}
          title={`${entry.section} · ${t("homePage.facts.bars", { count: entry.bars })}`}
        >
          {size === "md" && <span className="hidden truncate px-1.5 text-[11px] leading-none font-medium @min-[2.75rem]:block">{entry.section}</span>}
        </span>
      ))}
    </div>
  );
}
