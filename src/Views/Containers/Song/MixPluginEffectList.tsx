import { LayoutGrid, Loader2, Puzzle, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Input } from "@/Views/Components/Ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { MIX_PLUGIN_LIST_ALL, MIX_PLUGIN_LIST_ITEM_CLASS } from "@/Views/Models/Song/Config/MixEffectIconsConfig";
import type { MixPluginEffectListProps } from "@/Views/Models/Song/Interfaces/MixPluginEffectListProps";
import { PluginEffectGroups } from "@/Views/Models/Song/Models/PluginEffectGroups";

export function MixPluginEffectList({ target, presets, index, disabled, onAdded }: MixPluginEffectListProps)
{
  const { t } = useTranslation("home");
  const [query, setQuery] = useState("");
  const [plugin, setPlugin] = useState(MIX_PLUGIN_LIST_ALL);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const matches = useMemo(() => presets.searchEffects(query, Number.MAX_SAFE_INTEGER), [presets, query]);
  const plugins = useMemo(() => PluginEffectGroups.plugins(matches, (id) => ({ name: index.plugin(id)?.name ?? id, format: index.plugin(id)?.format ?? "" })), [index, matches]);
  const shown = plugin === MIX_PLUGIN_LIST_ALL ? matches : matches.filter((preset) => preset.pluginId === plugin);
  const groups = useMemo(() => PluginEffectGroups.byPlugin(shown), [shown]);

  const add = (id: string): void => {
    setBusy(id);
    setError(null);

    presets
      .addEffect(target, id)
      .then(onAdded)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => setBusy(null));
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-2" data-testid="mix-fx-plugins">
      <ToggleGroup
        aria-label={t("bootstrap.fx.library.plugins")}
        className="flex w-56 shrink-0 flex-col items-stretch overflow-y-auto"
        data-testid="mix-fx-plugin-list"
        orientation="vertical"
        size="sm"
        spacing={0.5}
        type="single"
        value={plugin}
        onValueChange={(next) => next !== "" && setPlugin(next)}
      >
        <ToggleGroupItem className={MIX_PLUGIN_LIST_ITEM_CLASS} data-testid="mix-fx-plugin-group-all" value={MIX_PLUGIN_LIST_ALL}>
          <LayoutGrid aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">{t("bootstrap.fx.library.pluginAll")}</span>
          <span className="text-muted-foreground tabular-nums group-data-[state=on]/choice:text-primary/70">{matches.length}</span>
        </ToggleGroupItem>
        {plugins.map((entry) => (
          <ToggleGroupItem key={entry.id} className={MIX_PLUGIN_LIST_ITEM_CLASS} data-testid={`mix-fx-plugin-group-${entry.id}`} title={entry.name} value={entry.id}>
            <Puzzle aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">{entry.name}</span>
            <span className="text-muted-foreground tabular-nums group-data-[state=on]/choice:text-primary/70">{entry.count}</span>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={t("bootstrap.fx.pluginSearch")}
            className="h-8 pl-8 text-sm"
            data-testid="mix-fx-plugin-search"
            placeholder={t("bootstrap.fx.pluginSearch")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {error !== null && <p className="text-xs text-destructive">{error}</p>}
        {shown.length === 0 && <p className="text-xs text-muted-foreground">{t("bootstrap.fx.pluginNone")}</p>}
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {groups.map(([pluginId, entries]) => (
            <div key={pluginId} className="flex flex-col gap-0.5 border-t pt-2 first:border-t-0 first:pt-0">
              {plugin === MIX_PLUGIN_LIST_ALL && (
                <span className="flex items-center gap-1.5 px-1 pb-0.5 text-xs font-semibold text-foreground/80">
                  <Puzzle aria-hidden="true" className="size-3.5" />
                  <span className="truncate">{index.plugin(pluginId)?.name ?? pluginId}</span>
                </span>
              )}
              {entries.map((preset) => (
                <button
                  key={preset.id}
                  aria-label={t("bootstrap.fx.library.add", { name: preset.name })}
                  className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-sm transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                  data-testid={`mix-fx-plugin-${preset.id}`}
                  disabled={disabled || busy !== null}
                  type="button"
                  onClick={() => add(preset.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{preset.id.endsWith("/default") ? t("bootstrap.fx.library.pluginDefault") : preset.name}</span>
                  {busy === preset.id && <Loader2 aria-label={t("bootstrap.fx.pluginAdding")} className="size-3.5 shrink-0 animate-spin" />}
                  {busy !== preset.id && preset.category !== null && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{preset.category}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
