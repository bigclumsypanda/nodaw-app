import { ListOrdered, Plus, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";

import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { MIX_EFFECT_KIND_ICONS } from "@/Views/Models/Song/Config/MixEffectIconsConfig";
import type { MixEffectsPanelProps } from "@/Views/Models/Song/Interfaces/MixEffectsPanelProps";
import { FxChainEdits } from "@/Views/Models/Song/Models/FxChainEdits";
import { FxSlotSummary } from "@/Views/Models/Song/Models/FxSlotSummary";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { DrawerCard } from "./DrawerCard";
import { MixEffectEditor } from "./MixEffectEditor";
import { MixEffectLibrary } from "./MixEffectLibrary";
import { MixEffectSlotRow } from "./MixEffectSlotRow";
import { MixEffectSortableSlot } from "./MixEffectSortableSlot";
import { SongSortableList } from "./SongSortableList";

export function MixEffectsPanel({ target: track, label, role, slots, picked, telemetry, meterSlot, note = null, onPick, onApply }: MixEffectsPanelProps)
{
  const { t } = useTranslation("home");
  const { agent } = useEditLock();
  const target = FxChainTarget.of(track)?.kind ?? "track";
  const descriptions = { track: "bootstrap.fx.description", bus: "bootstrap.fx.descriptionBus", master: "bootstrap.fx.descriptionMaster" } as const;
  const index = Math.min(Math.max(picked, 0), slots.length - 1);
  const slot = slots[index];
  const SettingsIcon = (slot === undefined ? undefined : MIX_EFFECT_KIND_ICONS[slot.kind]) ?? SlidersHorizontal;
  const settingsTitle = slot === undefined ? t("bootstrap.fx.settingsTitle") : (FxSlotSummary.name(slot) ?? t(`bootstrap.fx.kind.${slot.kind}`));

  const write = (next: readonly FxSlotDef[]): void => {
    onApply([FxChainEdits.command(track, next)]);
  };

  return (
    <>
      <DrawerCard className="min-w-[22rem] flex-[4]" icon={Plus} testId="mix-fx-library-card" title={t("bootstrap.fx.library.title")}>
        <MixEffectLibrary disabled={agent} role={role} slots={slots} target={track} onPick={onPick} onWrite={write} />
      </DrawerCard>
      <DrawerCard
        className="min-w-[17rem] flex-[3]"
        hint={agent ? t("bootstrap.fx.lockedAgent") : t(descriptions[target])}
        icon={ListOrdered}
        testId={`mix-fx-panel-${track}`}
        title={t("bootstrap.fx.panelTitle", { track: label })}
      >
        <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
          <SongSortableList
            axis="y"
            className="flex flex-col gap-0.5"
            ids={slots.map((_, at) => `mix-fx-slot-${at}`)}
            onMove={(from, to) => {
              write(FxChainEdits.reordered(slots, from, to));
              onPick(to);
            }}
          >
            {slots.map((entry, at) => (
              <MixEffectSortableSlot key={`${entry.kind}-${at}`} disabled={agent} id={`mix-fx-slot-${at}`}>
                {(handle) => (
                  <MixEffectSlotRow
                    count={slots.length}
                    handle={handle}
                    disabled={agent}
                    index={at}
                    selected={at === index}
                    slot={entry}
                    onBypass={(bypass) => write(FxChainEdits.changed(slots, at, { bypass }))}
                    onMove={(step) => {
                      write(FxChainEdits.moved(slots, at, step));
                      onPick(at + step);
                    }}
                    onRemove={() => {
                      write(FxChainEdits.removed(slots, at));
                      onPick(at < index ? index - 1 : index);
                    }}
                    onSelect={() => onPick(at)}
                  />
                )}
              </MixEffectSortableSlot>
            ))}
          </SongSortableList>
          {slots.length === 0 && <p className="text-xs text-muted-foreground">{t("bootstrap.fx.empty")}</p>}
        </div>
        {note !== null && <p className="text-xs text-destructive">{note}</p>}
      </DrawerCard>
      <DrawerCard className="min-w-[26rem] flex-[6]" icon={SettingsIcon} tipTarget="effect-settings" title={settingsTitle}>
        <div className="@container min-h-0 min-w-0 overflow-y-auto" data-testid="mix-fx-editor">
          {slot === undefined && <p className="text-xs text-muted-foreground">{t("bootstrap.fx.pick")}</p>}
          {slot !== undefined && (
            <MixEffectEditor
              disabled={agent}
              index={index}
              meterSlot={meterSlot}
              slot={slot}
              telemetry={telemetry}
              track={track}
              onChange={(patch) => write(FxChainEdits.changed(slots, index, patch))}
            />
          )}
        </div>
      </DrawerCard>
    </>
  );
}
