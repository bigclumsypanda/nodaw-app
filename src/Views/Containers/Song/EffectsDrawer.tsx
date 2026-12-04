import { Gauge, Merge, Wand2 } from "lucide-react";
import { type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { TrackInstrument } from "@/Application/Instruments/Models/TrackInstrument";
import { FX_BUS_PREFIX, FX_CHAIN_BUSES, FX_MASTER_TARGET } from "@/Domain/Music/Score/Config/FxKinds";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { TrackBadge } from "@/Views/Components/Instruments/TrackBadge";
import { useEffectsFocus } from "@/Views/Hooks/Song/useEffectsFocus";
import { cn } from "@/Views/Lib/Cn/cn";
import type { EffectsDrawerProps } from "@/Views/Models/Song/Interfaces/EffectsDrawerProps";
import { SongScoreCache } from "@/Views/Models/Song/Models/SongScoreCache";
import { ContentContext } from "@/Views/Providers/Content/content-context";

import { DrawerCard } from "./DrawerCard";
import { DrawerEmptyState } from "./DrawerEmptyState";
import { MixEffectsPanel } from "./MixEffectsPanel";

export function EffectsDrawer({ score, track, focus, telemetry, trackOrder, projectFiles }: EffectsDrawerProps)
{
  const { t } = useTranslation("home");
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const parsed = useMemo(() => SongScoreCache.parse(score), [score]);
  const shown = useEffectsFocus(focus);
  const [note, setNote] = useState<string | null>(null);
  const target = shown?.target ?? track;
  const slotsOf = (chain: string) => parsed.effects.find((entry) => entry.target === chain)?.slots ?? [];
  const buses = [FX_MASTER_TARGET, ...FX_CHAIN_BUSES.map((bus) => `${FX_BUS_PREFIX}${bus}`)];
  const busLabel = (chain: string): string => t(`bootstrap.fx.mixTarget.${chain.replace(FX_BUS_PREFIX, "")}`);

  const apply = useCallback((commands: readonly ScoreCommand[]): void => {
    const outcome = projectFiles.applyScoreTransaction(commands, { source: "user" });

    setNote(outcome.ok ? null : outcome.error);
  }, [projectFiles]);

  const chainButton = (chain: string, icon: ReactNode, label: string) => {
    const count = slotsOf(chain).length;
    const chosen = chain === target;

    return (
      <button
        key={chain}
        aria-pressed={chosen}
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-md border border-transparent px-1.5 py-1 text-left text-sm transition-colors hover:bg-accent",
          chosen && "border-primary/40 bg-primary/10 hover:bg-primary/15",
        )}
        data-testid={`effects-chain-${chain}`}
        type="button"
        onClick={() => focus.open(chain, 0)}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className={cn("shrink-0 text-xs tabular-nums", count > 0 ? "text-foreground" : "text-muted-foreground/60")}>{count > 0 ? count : "–"}</span>
      </button>
    );
  };

  const roleOf = (chain: string): string | null => parsed.tracks.find((entry) => entry.name === chain)?.role ?? null;
  let label = target ?? "";

  if (target !== null && buses.includes(target)) {
    label = busLabel(target);
  }

  return (
    <div className="flex h-full min-h-0 gap-3 p-3" data-testid="effects-drawer">
      <DrawerCard className="w-64 shrink-0 overflow-y-auto" icon={Wand2} title={t("bootstrap.effectsChains")}>
        <div className="flex flex-col gap-0.5" data-testid="effects-chains">
          <span className="px-1.5 text-xs text-muted-foreground">{t("bootstrap.effectsTracks")}</span>
          {trackOrder.map((name) => {
            const identity = TrackInstrument.inScore(parsed, name, content);
            const badge = identity === null ? null : <TrackBadge instrument={identity.instrument} role={identity.role} size="xs" />;

            return chainButton(name, badge, name);
          })}
          <span className="mt-2 px-1.5 text-xs text-muted-foreground">{t("bootstrap.effectsBuses")}</span>
          {buses.map((chain) => {
            const Icon = chain === FX_MASTER_TARGET ? Gauge : Merge;

            return chainButton(chain, <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />, busLabel(chain));
          })}
        </div>
      </DrawerCard>
      {target === null && (
        <DrawerCard className="flex-1" title={t("bootstrap.effectsPickTitle")}>
          <DrawerEmptyState description={t("bootstrap.effectsPickDescription")} icon={Wand2} testId="effects-drawer-empty" title={t("bootstrap.effectsPickTitle")} />
        </DrawerCard>
      )}
      {target !== null && (
        <MixEffectsPanel
          label={label}
          meterSlot={trackOrder.indexOf(target)}
          note={note}
          picked={shown?.target === target ? shown.slot : 0}
          role={roleOf(target)}
          slots={slotsOf(target)}
          target={target}
          telemetry={telemetry}
          onApply={apply}
          onPick={(slot) => focus.open(target, slot)}
        />
      )}
    </div>
  );
}
