import { Puzzle } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { PageSection } from "@/Views/Components/App/PageSection";
import { PluginChoiceGuide } from "@/Views/Components/Plugins/PluginChoiceGuide";
import { Input } from "@/Views/Components/Ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { PLUGIN_LIST_FILTER_RULES, PLUGIN_LIST_FILTERS } from "@/Views/Models/Plugins/Config/PluginListFilters";
import type { PluginSectionProps } from "@/Views/Models/Plugins/Interfaces/PluginSectionProps";
import type { PluginListFilter } from "@/Views/Models/Plugins/Types/PluginListFilter";

import { PluginRow } from "./PluginRow";

export function PluginListSection({ manager, snapshot }: PluginSectionProps)
{
  const { t } = useTranslation("plugins");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PluginListFilter>("all");
  const words = query.toLowerCase().split(/\s+/u).filter((word) => word !== "");
  const label = (row: { readonly name: string; readonly id: string }): string => (row.name === "" ? row.id : row.name);

  const rows = [...snapshot.rows]
    .filter(PLUGIN_LIST_FILTER_RULES[filter])
    .filter((row) => words.every((word) => `${row.name} ${row.vendor} ${row.id} ${row.path}`.toLowerCase().includes(word)))
    .sort((left, right) => label(left).localeCompare(label(right)));

  const choose = (value: string): void => {
    const chosen = PLUGIN_LIST_FILTERS.find((entry) => entry === value);

    if (chosen !== undefined) {
      setFilter(chosen);
    }
  };

  return (
    <PageSection description={t("list.description")} icon={Puzzle} testId="plugins-list" title={t("list.title")}>
      {snapshot.rows.length > 0 && <PluginChoiceGuide />}
      {snapshot.rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Input
            aria-label={t("list.filter")}
            className="h-8 max-w-72"
            data-testid="plugins-filter"
            placeholder={t("list.filter")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <ToggleGroup aria-label={t("list.filterLabel")} size="sm" spacing={1} type="single" value={filter} variant="outline" onValueChange={choose}>
            {PLUGIN_LIST_FILTERS.map((entry) => {
              const count = snapshot.rows.filter(PLUGIN_LIST_FILTER_RULES[entry]).length;

              return (
                <ToggleGroupItem key={entry} className="px-2.5" data-testid={`plugins-filter-${entry}`} disabled={entry !== "all" && count === 0} value={entry}>
                  {t(`list.filters.${entry}`, { count })}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>
          <span className="ml-auto text-sm text-muted-foreground tabular-nums">{t("list.shown", { shown: rows.length, total: snapshot.rows.length })}</span>
        </div>
      )}
      {!snapshot.ready && <p className="text-sm text-muted-foreground">{t("list.loading")}</p>}
      {snapshot.ready && snapshot.rows.length === 0 && snapshot.scan === null && <p className="text-sm text-muted-foreground" data-testid="plugins-empty">{t("list.empty")}</p>}
      {snapshot.rows.length > 0 && rows.length === 0 && <p className="text-sm text-muted-foreground">{t("list.noMatch")}</p>}
      <div className="flex flex-col gap-2">
        {rows.map((row) => <PluginRow key={row.id} manager={manager} row={row} />)}
      </div>
    </PageSection>
  );
}
