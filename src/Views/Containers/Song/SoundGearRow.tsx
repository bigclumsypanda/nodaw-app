import { Ban, RadioReceiver, Sparkles, Speaker } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { GearItem } from "@/Application/Gear/Interfaces/GearItem";
import { GearAssetFacts } from "@/Application/Gear/Models/GearAssetFacts";
import { GearAssetNames } from "@/Application/Gear/Models/GearAssetNames";
import { GearSearch } from "@/Application/Gear/Models/GearSearch";
import { NO_GEAR } from "@/Domain/Music/Score/Config/ScorePatterns";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { GEAR_CHAIN_OWN, SOUND_CHIP_CLASS } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import type { SoundGearRowProps } from "@/Views/Models/Song/Interfaces/SoundGearRowProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useGear } from "@/Views/Providers/Gear/gear-context";

import { GearPicker } from "./GearPicker";

export function SoundGearRow({ score, track, projectFiles, onApply, onNote }: SoundGearRowProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const gear = useGear();
  const current = score.tracks.find((entry) => entry.name === track);

  if (current === undefined) {
    return null;
  }

  const pick = (item: GearItem): void => {
    void gear?.assigner
      .prepare(item, track)
      .then(onApply)
      .catch((error: unknown) => onNote(error instanceof Error ? error.message : String(error)));
  };

  const row = (kind: "amp" | "cab"): ReactNode => {
    const label = kind === "amp" ? t("bootstrap.soundAmp") : t("bootstrap.soundCab");
    const Icon = kind === "amp" ? RadioReceiver : Speaker;
    const declared = score.gear.filter((entry) => entry.kind === kind);
    const value = current[kind] ?? GEAR_CHAIN_OWN;
    const asset = declared.find((entry) => entry.alias === value)?.asset;
    const refused = asset === undefined ? undefined : projectFiles.assets.refusedSamples().get(asset);
    const items = gear?.library.snapshot().items ?? [];
    const known = asset === undefined ? undefined : items.find((item) => GearAssetFacts.matches(item, asset));

    const choose = (next: string): void => {
      if (next !== "") {
        onApply([{ kind: "setTrack", track, [kind]: next === GEAR_CHAIN_OWN ? null : next }]);
      }
    };

    return (
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1" data-testid={`sound-gear-row-${kind}`}>
        <span className="flex h-7 items-center gap-1.5 text-xs text-muted-foreground">
          <Icon aria-hidden="true" className="size-3.5" />
          {label}
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <ToggleGroup aria-label={label} className="flex flex-wrap" disabled={locked} size="sm" spacing={1} type="single" value={value} onValueChange={choose}>
            <ToggleGroupItem className={SOUND_CHIP_CLASS} value={GEAR_CHAIN_OWN}>
              <Sparkles aria-hidden="true" className="size-3.5" />
              {t("bootstrap.soundGearChain")}
            </ToggleGroupItem>
            <ToggleGroupItem className={SOUND_CHIP_CLASS} value={NO_GEAR}>
              <Ban aria-hidden="true" className="size-3.5" />
              {t("bootstrap.soundGearNone")}
            </ToggleGroupItem>
            {declared.map((entry) => (
              <ToggleGroupItem key={entry.alias} className={SOUND_CHIP_CLASS} value={entry.alias}>
                {items.find((item) => GearAssetFacts.matches(item, entry.asset))?.name ?? GearAssetNames.display(entry.asset)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <GearPicker disabled={locked} kind={kind} label={t("bootstrap.soundGearLibraryFor", { label })} onPick={pick} />
        </div>
        {known !== undefined && refused === undefined && <span className="col-start-2 truncate text-xs text-muted-foreground">{GearSearch.facts(known)}</span>}
        {refused !== undefined && <span className="col-start-2 text-xs text-destructive">{t("bootstrap.soundGearRefused", { reason: refused })}</span>}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-2" data-testid="sound-gear">
      {row("amp")}
      {row("cab")}
    </div>
  );
}
