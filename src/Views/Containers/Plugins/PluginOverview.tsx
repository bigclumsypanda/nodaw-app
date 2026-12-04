import { CircleAlert, Cpu, Piano, Puzzle, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { StatTile } from "@/Views/Components/App/StatTile";
import { Button } from "@/Views/Components/Ui/button";
import { PLUGIN_LIST_FILTER_RULES } from "@/Views/Models/Plugins/Config/PluginListFilters";
import type { PluginSectionProps } from "@/Views/Models/Plugins/Interfaces/PluginSectionProps";

export function PluginOverview({ manager, snapshot }: PluginSectionProps)
{
  const { t } = useTranslation("plugins");
  const rows = snapshot.rows;
  const instruments = rows.filter(PLUGIN_LIST_FILTER_RULES.instrument);
  const effects = rows.filter(PLUGIN_LIST_FILTER_RULES.effect);
  const issues = rows.filter(PLUGIN_LIST_FILTER_RULES.issues).length;
  const inUse = (list: typeof rows): number => list.filter((row) => row.status === "ok").length;
  const description = snapshot.noticeAccepted ? <span data-testid="plugins-notice-accepted">{t("notice.accepted")}</span> : t("overview.description");

  return (
    <PageSection
      actions={
        <Button disabled={snapshot.scan !== null} size="sm" variant="ghost" onClick={() => void manager.refresh()}>
          {t("locations.rescan")}
        </Button>
      }
      description={description}
      icon={Cpu}
      testId="plugins-overview"
      title={t("overview.title")}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          hint={t("overview.pluginsHint", { clap: rows.filter((row) => row.format === "clap").length, vst3: rows.filter((row) => row.format === "vst3").length })}
          icon={Puzzle}
          label={t("overview.plugins")}
          value={String(rows.length)}
        />
        <StatTile hint={t("overview.on", { count: inUse(instruments) })} icon={Piano} label={t("overview.instruments")} value={String(instruments.length)} />
        <StatTile hint={t("overview.on", { count: inUse(effects) })} icon={SlidersHorizontal} label={t("overview.effects")} value={String(effects.length)} />
        <StatTile hint={issues === 0 ? t("overview.noIssues") : t("overview.issuesHint")} icon={CircleAlert} label={t("overview.issues")} value={String(issues)} />
      </div>
    </PageSection>
  );
}
