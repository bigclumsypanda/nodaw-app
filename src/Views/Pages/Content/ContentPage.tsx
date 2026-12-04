import { Download, Library, Package } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ContentRecommendations } from "@/Application/Content/Models/ContentRecommendations";
import { PageSection } from "@/Views/Components/App/PageSection";
import { StudioSetupButton } from "@/Views/Components/App/StudioSetupButton";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";
import { Input } from "@/Views/Components/Ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/Views/Components/Ui/tabs";
import { AvailablePackCard } from "@/Views/Containers/Content/AvailablePackCard";
import { ContentOverviewSection } from "@/Views/Containers/Content/ContentOverviewSection";
import { CoreOfferSection } from "@/Views/Containers/Content/CoreOfferSection";
import { InstalledPackCard } from "@/Views/Containers/Content/InstalledPackCard";
import { UserLibrarySection } from "@/Views/Containers/Content/UserLibrarySection";
import { useDemoClip } from "@/Views/Hooks/Content/useDemoClip";
import { useInstrumentAudition } from "@/Views/Hooks/Content/useInstrumentAudition";
import { PAGE_TABS_LIST_CLASS, PAGE_TABS_PANEL_CLASS, PAGE_TABS_TRIGGER_CLASS } from "@/Views/Models/App/Config/PageTabsConfig";
import type { ContentPageProps } from "@/Views/Models/Content/Interfaces/ContentPageProps";
import { useContent } from "@/Views/Providers/Content/content-context";

export function ContentPage({ playback }: ContentPageProps = {})
{
  const { t } = useTranslation("content");
  const { packs, loading, index, getCatalog } = useContent();
  const demo = useDemoClip();
  const audition = useInstrumentAudition({ session: playback ?? null, content: getCatalog });
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/u).filter((word) => word !== "");
  const matches = (pack: { readonly name: string; readonly id: string }): boolean => words.every((word) => `${pack.name} ${pack.id}`.toLowerCase().includes(word));
  const userPacks = packs.filter((pack) => pack.origin === "user");
  const catalogue = packs.filter((pack) => pack.origin !== "user");
  const installedIds = new Set(packs.map((pack) => pack.id));
  const available = (index?.packs ?? []).filter((pack) => !installedIds.has(pack.id));
  const shownInstalled = catalogue.filter(matches);
  const shownAvailable = available.filter(matches);

  const filter = (
    <Input
      aria-label={t("page.filter")}
      className="h-8 w-56"
      placeholder={t("page.filter")}
      value={query}
      onChange={(event) => setQuery(event.target.value)}
    />
  );

  return (
    <WorkspacePage actions={<StudioSetupButton />} description={t("page.description")} icon={Library} layout="sections" testId="content-panel" title={t("page.title")}>
      <CoreOfferSection />
      <ContentOverviewSection />
      <UserLibrarySection audition={audition} demo={demo} packs={userPacks} />
      <Tabs defaultValue="installed">
        <TabsList className={PAGE_TABS_LIST_CLASS} variant="line">
          <TabsTrigger className={PAGE_TABS_TRIGGER_CLASS} data-testid="content-tab-installed" value="installed">{t("tabs.installed", { count: catalogue.length })}</TabsTrigger>
          <TabsTrigger className={PAGE_TABS_TRIGGER_CLASS} data-testid="content-tab-available" value="available">{t("tabs.available", { count: available.length })}</TabsTrigger>
        </TabsList>
        <TabsContent forceMount className={PAGE_TABS_PANEL_CLASS} value="installed">
          <PageSection actions={filter} description={t("page.installedDescription")} icon={Package} testId="content-packs" title={t("page.installedTitle")}>
            {loading && <p className="text-sm text-muted-foreground">{t("installed.loading")}</p>}
            {!loading && catalogue.length === 0 && <p className="text-sm text-muted-foreground">{t("installed.empty")}</p>}
            {catalogue.length > 0 && shownInstalled.length === 0 && <p className="text-sm text-muted-foreground">{t("page.noMatch")}</p>}
            {shownInstalled.map((pack) => (
              <InstalledPackCard
                key={pack.id}
                audition={audition}
                demo={demo}
                indexed={index?.packs.find((entry) => entry.id === pack.id) ?? null}
                pack={pack}
                update={ContentRecommendations.update(pack, index?.packs ?? [])}
              />
            ))}
          </PageSection>
        </TabsContent>
        <TabsContent forceMount className={PAGE_TABS_PANEL_CLASS} value="available">
          <PageSection actions={filter} description={t("page.availableDescription")} icon={Download} testId="content-available" title={t("page.availableTitle")}>
            {index === null && <p className="text-sm text-muted-foreground">{t("available.noIndex")}</p>}
            {index !== null && available.length === 0 && <p className="text-sm text-muted-foreground">{t("available.empty")}</p>}
            {available.length > 0 && shownAvailable.length === 0 && <p className="text-sm text-muted-foreground">{t("page.noMatch")}</p>}
            {shownAvailable.map((pack) => <AvailablePackCard key={pack.id} demo={demo} pack={pack} />)}
          </PageSection>
        </TabsContent>
      </Tabs>
    </WorkspacePage>
  );
}
