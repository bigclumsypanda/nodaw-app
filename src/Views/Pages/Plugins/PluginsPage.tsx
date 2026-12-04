import { Puzzle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { StudioSetupButton } from "@/Views/Components/App/StudioSetupButton";
import { VstCompatibleLogo } from "@/Views/Components/App/VstCompatibleLogo";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/Views/Components/Ui/tabs";
import { FreePluginsSection } from "@/Views/Containers/Plugins/FreePluginsSection";
import { GearLibrarySection } from "@/Views/Containers/Plugins/GearLibrarySection";
import { PluginLibrarySection } from "@/Views/Containers/Plugins/PluginLibrarySection";
import { PluginListSection } from "@/Views/Containers/Plugins/PluginListSection";
import { PluginLocationsSection } from "@/Views/Containers/Plugins/PluginLocationsSection";
import { PluginNoticeSection } from "@/Views/Containers/Plugins/PluginNoticeSection";
import { PluginOverview } from "@/Views/Containers/Plugins/PluginOverview";
import { RecommendedPluginsSection } from "@/Views/Containers/Plugins/RecommendedPluginsSection";
import { WindowsPluginsSection } from "@/Views/Containers/Plugins/WindowsPluginsSection";
import { usePluginManagerSnapshot } from "@/Views/Hooks/Plugins/usePluginManagerSnapshot";
import { PAGE_TABS_LIST_CLASS, PAGE_TABS_PANEL_CLASS, PAGE_TABS_TRIGGER_CLASS } from "@/Views/Models/App/Config/PageTabsConfig";
import type { PluginsPageProps } from "@/Views/Models/Plugins/Interfaces/PluginsPageProps";

export function PluginsPage({ manager, library, installer, sfizz, browser }: PluginsPageProps)
{
  const { t } = useTranslation("plugins");
  const snapshot = usePluginManagerSnapshot(manager);

  return (
    <WorkspacePage
      actions={<StudioSetupButton />}
      description={t("page.description")}
      footer={<VstCompatibleLogo />}
      icon={Puzzle}
      layout="sections"
      testId="plugins-panel"
      title={t("page.title")}
    >
      <PluginNoticeSection manager={manager} snapshot={snapshot} />
      <PluginOverview manager={manager} snapshot={snapshot} />
      <PluginLibrarySection browser={browser} library={library} sfizz={sfizz} sfizzInstalled={sfizz.plugin() !== null} />
      <Tabs defaultValue="installed">
        <TabsList className={PAGE_TABS_LIST_CLASS} variant="line">
          <TabsTrigger className={PAGE_TABS_TRIGGER_CLASS} data-testid="plugins-tab-installed" value="installed">{t("tabs.installed", { count: snapshot.rows.length })}</TabsTrigger>
          <TabsTrigger className={PAGE_TABS_TRIGGER_CLASS} data-testid="plugins-tab-get" value="get">{t("tabs.get")}</TabsTrigger>
          <TabsTrigger className={PAGE_TABS_TRIGGER_CLASS} data-testid="plugins-tab-folders" value="folders">{t("tabs.folders")}</TabsTrigger>
        </TabsList>
        <TabsContent forceMount className={PAGE_TABS_PANEL_CLASS} value="installed">
          <WindowsPluginsSection browser={browser} snapshot={snapshot} />
          <PluginListSection manager={manager} snapshot={snapshot} />
        </TabsContent>
        <TabsContent forceMount className={PAGE_TABS_PANEL_CLASS} value="get">
          <FreePluginsSection browser={browser} installer={installer} />
          <RecommendedPluginsSection browser={browser} />
        </TabsContent>
        <TabsContent forceMount className={PAGE_TABS_PANEL_CLASS} value="folders">
          <PluginLocationsSection manager={manager} snapshot={snapshot} />
          <GearLibrarySection />
        </TabsContent>
      </Tabs>
    </WorkspacePage>
  );
}
