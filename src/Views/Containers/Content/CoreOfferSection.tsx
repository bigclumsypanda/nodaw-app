import { PackagePlus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { ByteSizeLabel } from "@/Views/Lib/Format/ByteSizeLabel";
import { useContent } from "@/Views/Providers/Content/content-context";

export function CoreOfferSection()
{
  const { t } = useTranslation("content");
  const { catalog, preference, download, answerCoreOffer } = useContent();
  const core = ContentRecommendations.core(catalog);

  if (preference.coreOfferAnswered || core.length === 0) {
    return null;
  }

  const description = t("core.description", {
    count: core.length,
    download: ByteSizeLabel.format(ContentRecommendations.downloadBytes(core)),
    size: ByteSizeLabel.format(ContentRecommendations.installedBytes(core)),
  });

  return (
    <PageSection
      actions={
        <>
          <Button variant="ghost" onClick={() => void answerCoreOffer()}>
            {t("core.skip")}
          </Button>
          <Button
            data-testid="content-core-install"
            onClick={() => {
              void download(core.map((pack) => pack.id));
              void answerCoreOffer();
            }}
          >
            {t("core.install")}
          </Button>
        </>
      }
      className="border-primary/40 bg-primary/5"
      description={description}
      icon={PackagePlus}
      testId="content-core-offer"
      title={t("core.title")}
    >
      <p className="text-sm text-muted-foreground">{core.map((pack) => pack.name).join(" · ")}</p>
    </PageSection>
  );
}
