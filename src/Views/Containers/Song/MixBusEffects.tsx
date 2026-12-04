import { Puzzle } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { PluginNodes } from "@/Application/Audio/Models/PluginNodes";
import { PluginSlotAvailability } from "@/Application/Plugins/Models/PluginSlotAvailability";
import { FX_BUS_PREFIX, FX_CHAIN_BUSES, FX_MASTER_TARGET } from "@/Domain/Music/Score/Config/FxKinds";
import { Button } from "@/Views/Components/Ui/button";
import { useInstalledPlugins } from "@/Views/Hooks/Plugins/useInstalledPlugins";
import { cn } from "@/Views/Lib/Cn/cn";
import type { MixBusEffectsProps } from "@/Views/Models/Song/Interfaces/MixBusEffectsProps";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

export function MixBusEffects({ score, open, onOpen }: MixBusEffectsProps)
{
  const { t } = useTranslation("home");
  const telemetry = usePlugins()?.services.telemetry ?? null;
  const targets = [FX_MASTER_TARGET, ...FX_CHAIN_BUSES.map((bus) => `${FX_BUS_PREFIX}${bus}`)];
  const slots = (target: string) => score.effects.find((chain) => chain.target === target)?.slots ?? [];

  const crashed = useSyncExternalStore(useCallback((listener: () => void) => telemetry?.subscribe(listener) ?? (() => undefined), [telemetry]), () =>
    (telemetry?.all() ?? [])
      .filter((entry) => entry.crashed)
      .map((entry) => entry.node)
      .join("\n"));

  const installed = useInstalledPlugins();
  const hasCrash = (target: string): boolean => crashed.split("\n").some((node) => PluginNodes.parse(node)?.target === target);
  const hasMissing = (target: string): boolean => installed !== null && slots(target).some((slot) => PluginSlotAvailability.missing(score, slot, installed) !== null);
  const warned = (target: string): boolean => hasCrash(target) || hasMissing(target);

  const mark = (target: string): string | undefined => {
    if (hasCrash(target)) {
      return `mix-fx-crashed-${target}`;
    }

    return hasMissing(target) ? `mix-fx-missing-${target}` : undefined;
  };

  return (
    <div className="flex flex-col gap-1.5" data-testid="mix-bus-effects">
      <span className="text-xs text-muted-foreground">{t("bootstrap.fx.mixChains")}</span>
      <div className="flex flex-wrap gap-1">
        {targets.map((target) => {
          const label = t(`bootstrap.fx.mixTarget.${target.replace(FX_BUS_PREFIX, "")}`);
          const count = slots(target).length;
          const plugin = slots(target).some((slot) => slot.kind === "plugin");

          return (
            <Button
              key={target}
              aria-expanded={open === target}
              aria-label={t("bootstrap.fx.open", { track: label })}
              className="relative h-6 px-2 text-[11px]"
              data-testid={`mix-fx-open-${target}`}
              size="sm"
              variant={open === target || count > 0 ? "secondary" : "ghost"}
              onClick={() => onOpen(target)}
            >
              {plugin && <Puzzle aria-label={t("plugins:track.badge")} className="size-3 text-primary" />}
              {label}
              {count > 0 && <span className="text-muted-foreground tabular-nums">{count}</span>}
              <span
                aria-hidden="true"
                className={cn("absolute -top-0.5 -right-0.5 size-2 rounded-full bg-destructive opacity-0 transition-opacity", warned(target) && "opacity-100")}
                data-testid={mark(target)}
              />
            </Button>
          );
        })}
      </div>
    </div>
  );
}
