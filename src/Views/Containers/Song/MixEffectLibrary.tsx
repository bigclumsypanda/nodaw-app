import { Plus, Puzzle, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { FX_CHAIN_PRESETS } from "@/Application/Audio/Config/FxChainPresetsConfig";
import { FxChainPresets } from "@/Application/Audio/Models/FxChainPresets";
import { Badge } from "@/Views/Components/Ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import { MIX_EFFECT_KIND_ICONS } from "@/Views/Models/Song/Config/MixEffectIconsConfig";
import { MIX_EFFECT_GROUPS, MIX_EFFECT_LIBRARY_VIEWS } from "@/Views/Models/Song/Config/MixEffectsConfig";
import type { MixEffectLibraryProps } from "@/Views/Models/Song/Interfaces/MixEffectLibraryProps";
import { FxChainEdits } from "@/Views/Models/Song/Models/FxChainEdits";
import { FxPresetNames } from "@/Views/Models/Song/Models/FxPresetNames";
import type { MixEffectLibraryView } from "@/Views/Models/Song/Types/MixEffectLibraryView";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { MixPluginEffectList } from "./MixPluginEffectList";

export function MixEffectLibrary({ target, slots, role, disabled, onWrite, onPick }: MixEffectLibraryProps)
{
  const { t } = useTranslation("home");
  const plugins = usePlugins();
  const [view, setView] = useState<MixEffectLibraryView>("effects");
  const fits = (roles: readonly string[]): boolean => roles.includes(target) || (role !== null && roles.includes(role));
  const presets = Object.entries(FX_CHAIN_PRESETS).sort(([, a], [, b]) => Number(fits(b.roles)) - Number(fits(a.roles)));
  const pluginCount = useMemo(() => plugins?.services.presets.searchEffects("", Number.MAX_SAFE_INTEGER).length ?? 0, [plugins]);
  const kinds = MIX_EFFECT_GROUPS.flatMap((group) => group.kinds);
  const counts = { effects: kinds.length, chains: presets.length, plugins: pluginCount } satisfies Record<MixEffectLibraryView, number>;
  const icons = { effects: Plus, chains: Sparkles, plugins: Puzzle } satisfies Record<MixEffectLibraryView, unknown>;
  const views = MIX_EFFECT_LIBRARY_VIEWS.filter((entry) => entry !== "plugins" || plugins !== null);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2" data-testid="mix-fx-library">
      <ToggleGroup
        aria-label={t("bootstrap.fx.library.title")}
        className="grid w-full grid-cols-3"
        size="sm"
        spacing={0}
        type="single"
        value={view}
        variant="outline"
        onValueChange={(next) => setView(views.find((entry) => entry === next) ?? view)}
      >
        {views.map((entry) => {
          const Icon = icons[entry];

          return (
            <ToggleGroupItem
              key={entry}
              className="group/choice h-8 min-w-0 gap-1 px-1.5 text-xs font-normal data-[state=on]:bg-primary/10 data-[state=on]:font-medium data-[state=on]:text-primary"
              data-testid={`mix-fx-library-view-${entry}`}
              value={entry}
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{t(`bootstrap.fx.library.${entry}`)}</span>
              <span className="text-muted-foreground tabular-nums group-data-[state=on]/choice:text-primary/70">{counts[entry]}</span>
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>
      <p className="text-xs text-muted-foreground">{t(`bootstrap.fx.library.${view}Hint`)}</p>
      <div className={cn("flex min-h-0 flex-1 flex-col", view !== "plugins" && "overflow-y-auto pr-1")}>
        {view === "effects" && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-1.5">
            {kinds.map((kind) => {
              const Icon = MIX_EFFECT_KIND_ICONS[kind] ?? Plus;
              const name = t(`bootstrap.fx.kind.${kind}`);
              const hint = t(`bootstrap.fx.kindHint.${kind}`);

              return (
                <button
                  key={kind}
                  aria-label={t("bootstrap.fx.library.add", { name })}
                  className="flex min-w-0 items-center gap-2 rounded-md border bg-card p-1.5 text-left transition-colors hover:border-primary/40 hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                  data-testid={`mix-fx-add-${kind}`}
                  disabled={disabled}
                  title={hint}
                  type="button"
                  onClick={() => {
                    onWrite(FxChainEdits.added(slots, kind));
                    onPick(slots.length);
                  }}
                >
                  <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-foreground/80">
                    <Icon className="size-4" />
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-sm font-medium">{name}</span>
                    <span className="truncate text-[11px] text-muted-foreground">{hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {view === "chains" && (
          <div className="flex flex-col gap-1">
            {presets.map(([name, preset]) => (
              <button
                key={name}
                aria-label={t("bootstrap.fx.library.add", { name: FxPresetNames.readable(name) })}
                className="flex min-w-0 flex-col items-start gap-0.5 rounded-md border bg-card px-2 py-1.5 text-left transition-colors hover:border-primary/40 hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                data-testid={`mix-fx-preset-${name}`}
                disabled={disabled}
                title={preset.about}
                type="button"
                onClick={() => {
                  onWrite(FxChainPresets.slots(name));
                  onPick(0);
                }}
              >
                <span className="flex w-full items-center gap-1.5">
                  <span className="truncate text-sm font-medium">{FxPresetNames.readable(name)}</span>
                  {fits(preset.roles) && <Badge className="ml-auto shrink-0 font-normal" variant="secondary">{t("bootstrap.fx.library.presetFits")}</Badge>}
                </span>
                <span className="line-clamp-2 text-[11px] text-muted-foreground">{preset.about}</span>
              </button>
            ))}
          </div>
        )}
        {view === "plugins" && plugins !== null && (
          <MixPluginEffectList
            disabled={disabled}
            index={plugins.services.index}
            presets={plugins.services.presets}
            target={target}
            onAdded={() => onPick(slots.length)}
          />
        )}
      </div>
    </div>
  );
}
