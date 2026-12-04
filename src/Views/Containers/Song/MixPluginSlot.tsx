import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useInstalledPlugins } from "@/Views/Hooks/Plugins/useInstalledPlugins";
import type { MixPluginSlotProps } from "@/Views/Models/Song/Interfaces/MixPluginSlotProps";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { MixPluginSlotParameters } from "./MixPluginSlotParameters";
import { PluginLiveControls } from "./PluginLiveControls";

export function MixPluginSlot({ track, index, slot }: MixPluginSlotProps)
{
  const { t } = useTranslation("home");
  const plugins = usePlugins();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sound = slot.arg ?? "";
  const installed = useInstalledPlugins();
  const plugin = plugins?.services.parameters.pluginOf(`plugin/${sound}`) ?? null;
  const missing = installed !== null && (plugin === null || !installed.has(plugin.id));

  const run = (work: () => Promise<unknown>): void => {
    setBusy(true);
    setError(null);
    work().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))).finally(() => setBusy(false));
  };

  return (
    <div className="flex flex-col gap-2 text-xs" data-testid="mix-fx-plugin">
      <span className="text-muted-foreground">{t("bootstrap.fx.pluginSound", { sound })}</span>
      {missing && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-foreground" data-testid="mix-fx-plugin-missing">
          {t("bootstrap.fx.pluginMissing", { plugin: plugin?.name ?? sound })}
        </p>
      )}
      {plugins !== null && !missing && <PluginLiveControls busy={busy || slot.bypass} name={sound} run={run} services={plugins.services} target={{ track, target: `fx${index}` }} />}
      {error !== null && <p className="text-destructive">{error}</p>}
      {plugins !== null && !missing && <MixPluginSlotParameters editor={plugins.services.parameters} place={{ chain: track, slot: index }} sound={`plugin/${sound}`} />}
    </div>
  );
}
