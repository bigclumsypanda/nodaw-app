import { FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PluginAvatar } from "@/Views/Components/Plugins/PluginAvatar";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";
import type { PluginRowProps } from "@/Views/Models/Plugins/Interfaces/PluginRowProps";
import { PluginRowIdentity } from "@/Views/Models/Plugins/Models/PluginRowIdentity";

import { PluginKindChoice } from "./PluginKindChoice";
import { PluginRatingChoice } from "./PluginRatingChoice";
import { PluginSettleChoice } from "./PluginSettleChoice";

export function PluginRow({ row, manager }: PluginRowProps)
{
  const { t } = useTranslation("plugins");
  const usable = row.status === "ok" || row.status === "disabled";
  const broken = row.status === "blocked" || row.status === "failed";
  const name = row.name === "" ? row.id : row.name;
  const instrument = row.kind === "instrument";
  const choices = row.status === "ok" && !row.measuring && (instrument || row.kind === "effect");
  const identity = PluginRowIdentity.text(row, t);

  return (
    <article
      className={cn("flex flex-col gap-3 rounded-lg border bg-background/40 px-4 py-3", row.status === "disabled" && "opacity-70", broken && "border-destructive/40")}
      data-testid={`plugin-row-${row.id}`}
    >
      <div className="flex items-start gap-3">
        <PluginAvatar row={row} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-base font-semibold">{name}</h3>
            <span className="truncate text-sm text-muted-foreground">{[row.vendor, row.version].filter((part) => part !== "").join(" · ")}</span>
            <Badge data-testid={`plugin-format-${row.id}`} variant="outline">{t(`list.format.${row.format}`)}</Badge>
            <Badge variant="outline">{t(`list.kind.${row.kind}`)}</Badge>
            {row.bridged && (
              <Badge data-testid={`plugin-bridged-${row.id}`} title={t("list.bridgedHint")} variant="outline">
                {t("list.bridged")}
              </Badge>
            )}
            {row.measuring && (
              <Badge data-testid={`plugin-measuring-${row.id}`} title={t("list.measuringHint")} variant="outline">
                {t("list.measuring")}
              </Badge>
            )}
            {row.status !== "ok" && <Badge data-testid={`plugin-status-${row.id}`} variant={broken ? "destructive" : "secondary"}>{t(`list.status.${row.status}`)}</Badge>}
          </div>
          <p className="text-sm text-muted-foreground" data-testid={`plugin-presets-${row.id}`}>
            {row.presets === 0 ? t("list.noPresets") : t("list.presets", { count: row.presets, measured: row.measured })}
            {row.measureFailed > 0 && <span title={t("list.measureFailedHint")}>{` · ${t("list.measureFailed", { count: row.measureFailed })}`}</span>}
            {row.measuredSilent > 0 && <span title={t("list.measuredSilentHint")}>{` · ${t("list.measuredSilent", { count: row.measuredSilent })}`}</span>}
            {row.measuringNow && ` · ${t("list.measuringNow")}`}
            {identity !== null && <span data-testid={`plugin-product-${row.id}`}>{` · ${identity}`}</span>}
            {(row.measureFailed > 0 || row.measuredSilent > 0) && (
              <Button
                className="ml-1 h-auto px-1 py-0"
                data-testid={`plugin-remeasure-${row.id}`}
                size="sm"
                variant="link"
                onClick={() => void manager.retryMeasurements(row.id)}
              >
                {t("list.measureAgain")}
              </Button>
            )}
          </p>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" title={row.path}>
            <FolderOpen aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="truncate">{row.path}</span>
          </p>
          {row.status === "blocked" && <p className="text-sm text-destructive">{t("list.blockedReason", { reason: row.reason ?? "" })}</p>}
          {row.status === "failed" && <p className="text-sm text-destructive">{t("list.failedReason", { reason: row.reason ?? "" })}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {broken && (
            <Button data-testid={`plugin-retry-${row.id}`} size="sm" variant="outline" onClick={() => void manager.retry(row.path)}>
              {t("list.retry")}
            </Button>
          )}
          {usable && (
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              {t("list.use")}
              <Switch
                aria-label={t("list.enabled", { name })}
                checked={row.status === "ok"}
                data-testid={`plugin-enabled-${row.id}`}
                onCheckedChange={(checked) => void manager.setEnabled(row.id, checked)}
              />
            </label>
          )}
        </div>
      </div>
      {choices && (
        <div className="flex flex-col gap-3 border-t pt-3 sm:ml-14" data-testid={`plugin-choices-${row.id}`}>
          <PluginRatingChoice manager={manager} row={row} />
          {instrument && <PluginKindChoice manager={manager} row={row} />}
          {instrument && <PluginSettleChoice manager={manager} row={row} />}
        </div>
      )}
    </article>
  );
}
