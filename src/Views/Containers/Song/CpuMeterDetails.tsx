import { useTranslation } from "react-i18next";

import { FX_BUS_PREFIX } from "@/Domain/Music/Score/Config/FxKinds";
import { useMixPluginLoad } from "@/Views/Hooks/Plugins/useMixPluginLoad";
import { useEngineLoad } from "@/Views/Hooks/Song/useEngineLoad";
import { cn } from "@/Views/Lib/Cn/cn";
import { CPU_HEAVIEST_TRACKS, CPU_HISTORY_LENGTH, CPU_LOAD_WARNING, CPU_METER_CRITICAL, CPU_METER_WARNING } from "@/Views/Models/Song/Config/EngineLoadConfig";
import { STATUS_LEVEL_TEXT } from "@/Views/Models/Song/Config/StatusCardConfig";
import type { CpuMeterDetailsProps } from "@/Views/Models/Song/Interfaces/CpuMeterDetailsProps";
import { CpuMeterReading } from "@/Views/Models/Song/Models/CpuMeterReading";

import { StatusShareRow } from "./StatusShareRow";
import { StatusSparkline } from "./StatusSparkline";

const SHARE_TONES: ReadonlyArray<readonly [number, string]> = [[CPU_METER_CRITICAL, "bg-destructive"], [CPU_METER_WARNING, "bg-warning"]];

const THRESHOLDS = [{ value: CPU_METER_WARNING, className: "stroke-warning/40" }, { value: CPU_METER_CRITICAL, className: "stroke-destructive/40" }];

function percent(value: number): string
{
  return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

function ShareRow({ label, value }: { readonly label: string; readonly value: number })
{
  return <StatusShareRow figure={percent(value)} label={label} share={value / 100} tone={SHARE_TONES.find(([limit]) => value >= limit)?.[1] ?? "bg-primary"} />;
}

export function CpuMeterDetails({ telemetry, app, trackIds, history }: CpuMeterDetailsProps)
{
  const { t } = useTranslation("home");
  const view = useEngineLoad(telemetry);
  const mixPlugins = useMixPluginLoad();
  const reading = CpuMeterReading.of(view.load, app);
  const ids = trackIds();

  const heaviest = view.trackLoad
    .map((cost, index) => ({ id: ids[index] ?? `#${index + 1}`, cost }))
    .filter((track) => track.cost > 0)
    .sort((left, right) => right.cost - left.cost)
    .slice(0, CPU_HEAVIEST_TRACKS);

  const mixing = view.load === null ? 0 : view.load.average - view.trackLoad.reduce((sum, cost) => sum + cost, 0);

  const costs = [
    ...heaviest.map((track) => ({ key: `track:${track.id}`, label: track.id, cost: track.cost })),
    ...(mixing > 0 ? [{ key: "mixing", label: t("bootstrap.cpuMixing"), cost: mixing }] : []),
    ...mixPlugins.map(([target, cpu]) => ({ key: target, label: t("bootstrap.cpuMixPlugin", { chain: t(`bootstrap.fx.mixTarget.${target.replace(FX_BUS_PREFIX, "")}`) }), cost: cpu })),
  ];

  const largest = Math.max(...costs.map((entry) => entry.cost), 0);

  return (
    <div className="flex flex-col gap-2">
      {reading !== null && (
        <div className={cn("flex flex-col gap-1", STATUS_LEVEL_TEXT[reading.level])}>
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-xl font-semibold whitespace-nowrap tabular-nums">{Math.round(reading.value)}%</span>
            <span className="text-muted-foreground tabular-nums">{t("bootstrap.cpuPeak", { peak: Math.round(Math.max(reading.peak, ...history)) })}</span>
          </div>
          <StatusSparkline length={CPU_HISTORY_LENGTH} lines={THRESHOLDS} top={Math.min(100, Math.max(CPU_METER_CRITICAL + 10, ...history.map((value) => value * 1.15)))} values={history} />
        </div>
      )}
      <div className="flex flex-col gap-1">
        {app.now !== null && <ShareRow label={t("bootstrap.cpuApp")} value={app.now} />}
        {view.load !== null && <ShareRow label={t("bootstrap.cpuBudget")} value={view.load.p99} />}
      </div>
      {costs.length > 0 && (
        <div className="flex flex-col gap-1 border-t pt-2">
          <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{t("bootstrap.cpuHeaviest")}</span>
          {costs.map((entry) => <StatusShareRow key={entry.key} figure={percent(entry.cost)} label={entry.label} share={largest > 0 ? entry.cost / largest : 0} tone="bg-primary/70" />)}
        </div>
      )}
      {view.realtime === "off" && <span className="text-warning">{t("bootstrap.cpuRealtimeOff")}</span>}
      {view.load !== null && view.load.p99 >= CPU_LOAD_WARNING && <span className="text-warning">{t("bootstrap.cpuNearLimit")}</span>}
    </div>
  );
}
