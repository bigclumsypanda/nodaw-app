import { Download, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Progress } from "@/Views/Components/Ui/progress";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { FreePluginRowProps } from "@/Views/Models/Plugins/Interfaces/FreePluginRowProps";

export function FreePluginRow({ entry, progress, error, onInstall, onCancel, onRemove, onOpenLicence }: FreePluginRowProps)
{
  const { t } = useTranslation("plugins");
  const installed = entry.installed !== null;
  const outdated = installed && entry.installed !== entry.version;

  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-background/40 p-3.5 text-sm" data-testid={`plugins-free-${entry.id}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-base font-semibold">{entry.name}</span>
            <span className="text-muted-foreground">{entry.vendor} · {entry.version}</span>
            <Badge variant="outline">{t(`install.kind.${entry.kind}`)}</Badge>
            {installed && <Badge variant="secondary">{outdated ? t("install.installedVersion", { version: entry.installed }) : t("install.installed")}</Badge>}
          </span>
          <span className="text-sm text-muted-foreground">{entry.about}</span>
          <span className="text-xs text-muted-foreground">
            <button className="underline-offset-2 hover:underline" type="button" onClick={onOpenLicence}>{t("install.licence", { licence: entry.licence })}</button>
            {" · "}
            {t("install.size", { size: ByteSizeLabel.format(entry.bytes) })}
          </span>
        </div>
        {progress === undefined && <FreePluginActions entry={entry} outdated={outdated} onInstall={onInstall} onRemove={onRemove} />}
      </div>
      {progress !== undefined && <FreePluginProgress progress={progress} onCancel={onCancel} />}
      {!entry.compatible && <p className="text-xs text-muted-foreground">{t("install.incompatible")}</p>}
      {error !== undefined && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </li>
  );
}

function FreePluginActions({ entry, outdated, onInstall, onRemove }: Pick<FreePluginRowProps, "entry" | "onInstall" | "onRemove"> & { readonly outdated: boolean })
{
  const { t } = useTranslation("plugins");
  const installed = entry.installed !== null;

  return (
    <div className="flex shrink-0 items-center gap-1">
      {(!installed || outdated) && (
        <Button data-testid={`plugins-free-install-${entry.id}`} disabled={!entry.compatible} size="sm" variant="outline" onClick={onInstall}>
          <Download aria-hidden="true" className="size-3.5" />
          {outdated ? t("install.update") : t("install.install")}
        </Button>
      )}
      {installed && (
        <Button aria-label={t("install.remove", { name: entry.name })} className="size-7" data-testid={`plugins-free-remove-${entry.id}`} size="icon" variant="ghost" onClick={onRemove}>
          <Trash2 aria-hidden="true" className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

function FreePluginProgress({ progress, onCancel }: Pick<FreePluginRowProps, "progress" | "onCancel">)
{
  const { t } = useTranslation("plugins");
  const downloading = progress?.phase === "download";

  let label = t("install.starting");
  let value = 0;

  if (progress !== null && progress !== undefined && downloading) {
    label = `${ByteSizeLabel.format(progress.done)} / ${ByteSizeLabel.format(progress.total)}`;
    value = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  } else if (progress !== null && progress !== undefined) {
    label = t("install.unpacking");
    value = 100;
  }

  return (
    <div className="flex items-center gap-2">
      <Progress aria-label={label} className="flex-1" value={value} />
      <span className="text-xs text-muted-foreground tabular-nums">{label}</span>
      <Button disabled={!downloading} size="sm" variant="ghost" onClick={onCancel}>{t("install.cancel")}</Button>
    </div>
  );
}
