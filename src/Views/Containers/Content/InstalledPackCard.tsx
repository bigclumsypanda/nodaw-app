import { FolderOpen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { LicenseKind } from "@/Application/Content/Models/LicenseKind";
import type { ContentVerifyResult } from "@/Application/Ports/Interfaces/ContentPort";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/Views/Components/Ui/alert-dialog";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { InstalledPackCardProps } from "@/Views/Models/Content/Interfaces/InstalledPackCardProps";
import { useContent } from "@/Views/Providers/Content/content-context";

import { PackDemoButton } from "./PackDemoButton";
import { PackDownloadStatus } from "./PackDownloadStatus";
import { PackInstrumentList } from "./PackInstrumentList";
import { PackSamplerNotes } from "./PackSamplerNotes";

export function InstalledPackCard({ pack, indexed, update, demo, audition = null }: InstalledPackCardProps)
{
  const { t } = useTranslation("content");
  const { t: tCommon } = useTranslation("common");
  const { busy, preference, downloads, verify, remove, download, setOffered, setEnabled, libraries } = useContent();
  const [verification, setVerification] = useState<ContentVerifyResult | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const offered = !preference.notOffered.includes(pack.id);
  const enabled = !preference.disabled.includes(pack.id);
  const updating = downloads.has(pack.id);
  const shareAlike = LicenseKind.isShareAlike(pack.license?.id ?? indexed?.license.id ?? "");

  const facts = [
    pack.instruments.length > 0 ? t("pack.instrumentCount", { count: pack.instruments.length }) : null,
    t("pack.files", { count: pack.fileCount, size: ByteSizeLabel.format(pack.bytesTotal) }),
    pack.license === null || pack.origin === "user" ? null : t("pack.license", { id: pack.license.id, author: pack.license.author }),
  ].filter((fact) => fact !== null);

  const runVerify = (): void => {
    void verify(pack.id).then(setVerification).catch(() => {
      setVerification({ id: pack.id, valid: false, checked: 0, issues: [] });
    });
  };

  return (
    <article className={cn("flex flex-col overflow-hidden rounded-lg border bg-background/40", !enabled && "opacity-75")} data-testid={`content-installed-${pack.id}`}>
      <div className="flex flex-wrap items-start gap-3 p-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold">{pack.name}</h3>
            <span className="text-sm text-muted-foreground">{t("pack.version", { version: pack.version })}</span>
            {pack.origin === "user" && <Badge variant="secondary">{t("pack.user")}</Badge>}
            {shareAlike && <Badge title={t("pack.shareAlikeHint")} variant="outline">{t("pack.shareAlike")}</Badge>}
            {!enabled && <Badge variant="outline">{t("pack.off")}</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">{facts.join(" · ")}</p>
          {pack.library !== null && (
            <p
              className={cn("flex min-w-0 items-center gap-1.5 text-xs", pack.library.missing ? "text-destructive" : "text-muted-foreground")}
              data-testid={`content-library-${pack.id}`}
              title={pack.library.path}
            >
              <FolderOpen aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{pack.library.missing ? t("libraries.missing", { path: pack.library.path }) : t("libraries.plays", { path: pack.library.path })}</span>
              {pack.library.missing && (
                <Button className="h-6 px-2 text-xs" size="sm" variant="outline" onClick={() => void libraries.locate(pack.id)}>
                  {t("libraries.locate")}
                </Button>
              )}
            </p>
          )}
          {pack.models.length > 0 && <p className="line-clamp-2 text-xs text-muted-foreground">{t("pack.models", { names: pack.models.map((model) => model.name).join(", ") })}</p>}
          {pack.models.map((model) => model.attribution).filter((attribution) => attribution !== undefined).map((attribution) => (
            <p key={attribution} className="text-xs font-medium">
              {attribution}
            </p>
          ))}
          {pack.gear.length > 0 && <p className="line-clamp-2 text-xs text-muted-foreground">{t("pack.gear", { names: pack.gear.map((gear) => gear.name).join(", ") })}</p>}
          {pack.error !== null && <p className="text-sm text-destructive">{t("pack.error", { error: pack.error })}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {indexed?.demo !== undefined && <PackDemoButton demo={demo} id={pack.id} />}
          {update !== null && !updating && (
            <Button data-testid={`content-update-${pack.id}`} size="sm" onClick={() => void download([pack.id])}>
              {t("pack.update")}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy || updating} onClick={runVerify}>
            {t("pack.verify")}
          </Button>
          <Button className="text-destructive hover:text-destructive" size="sm" variant="ghost" disabled={busy || updating} onClick={() => setConfirmRemoval(true)}>
            {t("pack.remove")}
          </Button>
        </div>
      </div>
      {updating && (
        <div className="px-4 pb-3">
          <PackDownloadStatus id={pack.id} progress={downloads.get(pack.id) ?? null} />
        </div>
      )}
      {verification !== null && (
        <p className={cn("px-4 pb-3 text-sm", verification.valid ? "text-muted-foreground" : "text-destructive")} data-testid={`content-verify-${pack.id}`}>
          {verification.valid ? t("pack.verifyOk", { count: verification.checked }) : t("pack.verifyFailed", { count: verification.issues.length })}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-x-8 gap-y-3 border-t bg-muted/20 px-4 py-3">
        <label className="flex max-w-sm items-start gap-2.5 text-sm">
          <Switch checked={enabled} className="mt-0.5" data-testid={`content-enabled-${pack.id}`} size="sm" onCheckedChange={(checked) => void setEnabled(pack.id, checked)} />
          <span className="flex flex-col">
            <span className="font-medium">{t("pack.enabled")}</span>
            <span className="text-xs text-muted-foreground">{t("pack.enabledHint")}</span>
          </span>
        </label>
        <label className="flex max-w-sm items-start gap-2.5 text-sm">
          <Switch checked={offered} className="mt-0.5" data-testid={`content-offered-${pack.id}`} size="sm" onCheckedChange={(checked) => void setOffered(pack.id, checked)} />
          <span className="flex flex-col">
            <span className="font-medium">{t("pack.offered")}</span>
            <span className="text-xs text-muted-foreground">{t("pack.offeredHint")}</span>
          </span>
        </label>
      </div>
      {pack.instruments.length > 0 && <PackInstrumentList active={enabled && offered} audition={enabled ? audition : null} pack={pack} />}
      {pack.warnings.length > 0 && <PackSamplerNotes packId={pack.id} warnings={pack.warnings} />}
      <AlertDialog open={confirmRemoval} onOpenChange={setConfirmRemoval}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pack.removeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("pack.removeDescription", { name: pack.name, size: ByteSizeLabel.format(pack.bytesTotal) })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tCommon("actions.cancel")}</AlertDialogCancel>
            <AlertDialogAction data-testid={`content-remove-confirm-${pack.id}`} onClick={() => void remove(pack.id)}>
              {t("pack.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
