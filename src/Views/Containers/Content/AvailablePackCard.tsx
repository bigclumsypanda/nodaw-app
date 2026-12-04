import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { LicenseKind } from "@/Application/Content/Models/LicenseKind";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import type { AvailablePackCardProps } from "@/Views/Models/Content/Interfaces/AvailablePackCardProps";
import { useContent } from "@/Views/Providers/Content/content-context";

import { PackDemoButton } from "./PackDemoButton";
import { PackDownloadStatus } from "./PackDownloadStatus";
import { PackTermsDialog } from "./PackTermsDialog";

export function AvailablePackCard({ pack, demo }: AvailablePackCardProps)
{
  const { t } = useTranslation("content");
  const { downloads, download, acceptTerms } = useContent();
  const [reviewing, setReviewing] = useState(false);
  const downloading = downloads.has(pack.id);
  const needsTerms = pack.acceptance !== undefined;
  const models = pack.models ?? [];
  const modelNames = t("pack.models", { names: models.map((model) => model.name).join(", ") });
  const contents = models.length > 0 ? modelNames : t("pack.instruments", { names: pack.instruments.map((instrument) => instrument.name).join(", ") });

  const accept = (): void => {
    setReviewing(false);
    void acceptTerms(pack.id).then(() => download([pack.id]));
  };

  const shareAlike = LicenseKind.isShareAlike(pack.license.id);
  const tier = shareAlike ? "share-alike" : pack.tier;

  return (
    <article className="flex flex-col gap-3 rounded-lg border bg-background/40 p-4" data-testid={`content-available-${pack.id}`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="truncate text-base font-semibold">{pack.name}</h3>
            <Badge variant={shareAlike ? "outline" : "secondary"} title={shareAlike ? t("pack.shareAlikeHint") : undefined}>
              {t(`tiers.${tier}`)}
            </Badge>
          </div>
          <p className="text-sm">{pack.summary}</p>
          <p className="text-sm text-muted-foreground">
            {t("pack.sizes", { download: ByteSizeLabel.format(ContentRecommendations.downloadBytes([pack])), size: ByteSizeLabel.format(pack.installedBytes) })}
            {" · "}
            {t("pack.license", { id: pack.license.id, author: pack.license.author })}
          </p>
          {(models.length > 0 || pack.instruments.length > 0) && <p className="line-clamp-2 text-xs text-muted-foreground">{contents}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {pack.demo !== undefined && <PackDemoButton demo={demo} id={pack.id} />}
          {!downloading && (
            <Button data-testid={`content-install-${pack.id}`} size="sm" onClick={() => (needsTerms ? setReviewing(true) : void download([pack.id]))}>
              {t(needsTerms ? "pack.reviewTerms" : "pack.install")}
            </Button>
          )}
        </div>
      </div>
      {downloading && <PackDownloadStatus id={pack.id} progress={downloads.get(pack.id) ?? null} />}
      {needsTerms && <PackTermsDialog open={reviewing} pack={pack} onAccept={accept} onOpenChange={setReviewing} />}
    </article>
  );
}
