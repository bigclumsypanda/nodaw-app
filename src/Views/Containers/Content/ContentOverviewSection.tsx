import { ArrowUpCircle, HardDrive, Package, Piano } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { PageSection } from "@/Views/Components/App/PageSection";
import { StatTile } from "@/Views/Components/App/StatTile";
import { Button } from "@/Views/Components/Ui/button";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import { useContent } from "@/Views/Providers/Content/content-context";

export function ContentOverviewSection()
{
  const { t } = useTranslation("content");
  const { root, packs, busy, lastError, index, indexError, preference, install, refreshIndex } = useContent();
  const diskUse = packs.reduce((total, pack) => total + pack.bytesTotal, 0);
  const userPacks = packs.filter((pack) => pack.origin === "user").length;
  const instruments = packs.reduce((total, pack) => total + pack.instruments.length, 0);
  const hidden = preference.hiddenInstruments?.length ?? 0;
  const updates = packs.filter((pack) => ContentRecommendations.update(pack, index?.packs ?? []) !== null).length;

  return (
    <PageSection
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={() => void refreshIndex()}>
            {t("overview.reloadIndex")}
          </Button>
          <Button data-testid="content-install-folder" disabled={busy} size="sm" variant="outline" onClick={() => void install()}>
            {t("overview.installFolder")}
          </Button>
        </>
      }
      description={t("overview.description")}
      icon={HardDrive}
      testId="content-overview"
      title={t("overview.title")}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile hint={t("overview.packsHint", { count: userPacks })} icon={Package} label={t("overview.packs")} testId="content-pack-count" value={String(packs.length)} />
        <StatTile
          hint={hidden === 0 ? t("overview.allOffered") : t("overview.instrumentsHint", { count: hidden })}
          icon={Piano}
          label={t("overview.instruments")}
          value={String(instruments)}
        />
        <StatTile hint={t("overview.diskHint")} icon={HardDrive} label={t("overview.disk")} testId="content-disk-use" value={ByteSizeLabel.format(diskUse)} />
        <StatTile hint={updates === 0 ? t("overview.upToDate") : t("overview.updatesHint")} icon={ArrowUpCircle} label={t("overview.updates")} value={String(updates)} />
      </div>
      <p className="truncate text-xs text-muted-foreground" data-testid="content-root" title={root}>
        {t("overview.root")}: {root}
      </p>
      {index === null && indexError === null && <p className="text-xs text-muted-foreground">{t("overview.indexLoading")}</p>}
      {indexError !== null && <p className="text-xs text-warning" data-testid="content-index-error">{t("overview.indexError", { error: indexError })}</p>}
      {lastError !== null && <p className="text-xs text-destructive" data-testid="content-error">{lastError}</p>}
    </PageSection>
  );
}
