import { useTranslation } from "react-i18next";

import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/Views/Components/Ui/dialog";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { RecommendedPacksDialogProps } from "@/Views/Models/App/Interfaces/RecommendedPacksDialogProps";
import { useContent } from "@/Views/Providers/Content/content-context";

export function RecommendedPacksDialog({ packs, title, onClose }: RecommendedPacksDialogProps)
{
  const { t } = useTranslation("content");
  const { download } = useContent();

  return (
    <Dialog
      open={packs.length > 0}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent data-testid="recommended-packs-dialog">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{t("recommended.description")}</DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2">
          {packs.map((pack) => (
            <li key={pack.id} className="flex items-start justify-between gap-3 rounded-md border border-border/60 p-2.5 text-xs">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">{pack.name}</span>
                <span className="text-[11px] text-muted-foreground">{pack.summary}</span>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-[11px] text-muted-foreground">
                <span className="tabular-nums">{ByteSizeLabel.format(ContentRecommendations.downloadBytes([pack]))}</span>
                <Badge variant="outline">{pack.license.id}</Badge>
              </div>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            {t("recommended.skip")}
          </Button>
          <Button
            data-testid="recommended-packs-install"
            onClick={() => {
              void download(packs.map((pack) => pack.id));
              onClose();
            }}
          >
            {t("recommended.installAll", { count: packs.length, download: ByteSizeLabel.format(ContentRecommendations.downloadBytes(packs)) })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
