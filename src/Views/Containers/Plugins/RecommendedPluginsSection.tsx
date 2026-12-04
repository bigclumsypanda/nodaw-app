import { ExternalLink, ThumbsUp } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { Button } from "@/Views/Components/Ui/button";
import { RECOMMENDED_PLUGINS } from "@/Views/Models/Plugins/Config/RecommendedPlugins";
import type { RecommendedPluginsSectionProps } from "@/Views/Models/Plugins/Interfaces/RecommendedPluginsSectionProps";

export function RecommendedPluginsSection({ browser }: RecommendedPluginsSectionProps)
{
  const { t } = useTranslation("plugins");

  return (
    <PageSection description={t("recommended.description")} icon={ThumbsUp} testId="plugins-recommended" title={t("recommended.title")}>
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {RECOMMENDED_PLUGINS.map((plugin) => (
          <li key={plugin.id} className="flex items-start justify-between gap-3 rounded-lg border bg-background/40 p-3.5 text-sm">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-base font-semibold">{plugin.name}</span>
              <span className="text-xs text-muted-foreground">{t(`recommended.${plugin.id}`)} {t("recommended.licence", { licence: plugin.licence })}</span>
            </div>
            <Button data-testid={`plugins-recommended-${plugin.id}`} size="sm" variant="ghost" onClick={() => void browser.openExternalUrl(plugin.url).catch(() => undefined)}>
              <ExternalLink aria-hidden="true" className="size-3.5" />
              {t("recommended.open")}
            </Button>
          </li>
        ))}
      </ul>
    </PageSection>
  );
}
