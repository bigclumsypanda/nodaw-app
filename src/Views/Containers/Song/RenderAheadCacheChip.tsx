import { HardDrive } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { RenderAheadUsage } from "@/Application/Ports/Interfaces/RenderAheadPort";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/Views/Components/Ui/tooltip";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import { STATUS_CARD_CLASS } from "@/Views/Models/Song/Config/StatusCardConfig";
import { useRenderAhead, useRenderAheadSnapshot } from "@/Views/Providers/RenderAhead/render-ahead-context";
import { useTips } from "@/Views/Providers/Tips/tips-context";

import { StatusShareRow } from "./StatusShareRow";

export function RenderAheadCacheChip()
{
  const { t } = useTranslation("home");
  const renderAhead = useRenderAhead();
  const tips = useTips();
  const { done, total, mode } = useRenderAheadSnapshot();
  const [usage, setUsage] = useState<RenderAheadUsage | null>(null);

  useEffect(() => {
    const disk = renderAhead?.store.disk;
    let live = true;

    if (disk === undefined) {
      return;
    }

    const read = (): void => {
      void disk.usage().then((used) => {
        if (live) {
          setUsage(used);
        }
      }).catch(() => undefined);
    };

    const unsubscribe = disk.subscribe(read);

    read();

    return () => {
      live = false;
      unsubscribe();
    };
  }, [renderAhead, done, total, mode]);

  if (usage === null || (usage.bytes === 0 && mode === "off")) {
    return null;
  }

  const all = ByteSizeLabel.format(usage.bytes);
  const project = usage.projectBytes === null ? null : ByteSizeLabel.format(usage.projectBytes);

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            className="flex shrink-0 items-center gap-1 rounded-sm px-1 tabular-nums transition-colors hover:bg-accent hover:text-foreground"
            data-testid="render-ahead-cache"
            type="button"
            onClick={() => tips?.openSetting("render-ahead-cache")}
          >
            <HardDrive aria-hidden="true" className="size-3" />
            {project === null ? t("bootstrap.renderAhead.cache", { size: all }) : t("bootstrap.renderAhead.cacheShare", { project, all })}
          </button>
        </TooltipTrigger>
        <TooltipContent hideArrow className={STATUS_CARD_CLASS} data-testid="render-ahead-cache-details" sideOffset={8}>
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-4 text-primary">
              <span className="text-xl font-semibold whitespace-nowrap tabular-nums">{all}</span>
              <span className="text-right text-muted-foreground">{t("bootstrap.renderAhead.cacheDetail")}</span>
            </div>
            {usage.projectBytes !== null && project !== null && (
              <div className="flex flex-col gap-1">
                <StatusShareRow figure={project} label={t("bootstrap.renderAhead.cacheProject")} share={usage.bytes > 0 ? usage.projectBytes / usage.bytes : 0} />
                <StatusShareRow
                  figure={ByteSizeLabel.format(usage.bytes - usage.projectBytes)}
                  label={t("bootstrap.renderAhead.cacheOthers")}
                  share={usage.bytes > 0 ? (usage.bytes - usage.projectBytes) / usage.bytes : 0}
                  tone="bg-primary/50"
                />
              </div>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
