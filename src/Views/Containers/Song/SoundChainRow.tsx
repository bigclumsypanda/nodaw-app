import { Ban, Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";

import { NO_INSTRUMENT_CHAIN } from "@/Application/Audio/Config/InstrumentChainsConfig";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { SOUND_CHAIN_GROUPS } from "@/Views/Models/Song/Config/SoundChainGroupsConfig";
import { SOUND_CHIP_CLASS, SOUND_DRAWER_CHAIN_DEFAULT } from "@/Views/Models/Song/Config/SoundDrawerConfig";
import type { SoundChainRowProps } from "@/Views/Models/Song/Interfaces/SoundChainRowProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SoundGlyphIcon } from "./SoundGlyphIcon";

export function SoundChainRow({ view, onChange }: SoundChainRowProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const ownless = view.soundDefault === null;
  const requested = ownless && view.requested === NO_INSTRUMENT_CHAIN ? null : view.requested;
  const value = requested ?? SOUND_DRAWER_CHAIN_DEFAULT;
  let ownLabel = t("bootstrap.soundChainNone");

  if (view.soundDefault !== null) {
    ownLabel = t("bootstrap.soundChainDefault", { chain: t(`bootstrap.soundChainName.${view.soundDefault}`, { defaultValue: view.soundDefault }) });
  }

  const select = (next: string): void => {
    if (next !== "") {
      onChange(next === SOUND_DRAWER_CHAIN_DEFAULT ? null : next);
    }
  };

  return (
    <div className="flex flex-col gap-2.5" data-testid="sound-chain">
      <ToggleGroup
        aria-label={t("bootstrap.soundChain")}
        className="flex w-full flex-col items-stretch gap-2"
        disabled={locked}
        size="sm"
        spacing={1}
        type="single"
        value={value}
        onValueChange={select}
      >
        <div className="flex flex-wrap gap-1">
          <ToggleGroupItem className={SOUND_CHIP_CLASS} value={SOUND_DRAWER_CHAIN_DEFAULT}>
            {ownless ? <Ban aria-hidden="true" className="size-3.5" /> : <Sparkles aria-hidden="true" className="size-3.5" />}
            {ownLabel}
          </ToggleGroupItem>
          {!ownless && (
            <ToggleGroupItem className={SOUND_CHIP_CLASS} value={NO_INSTRUMENT_CHAIN}>
              <Ban aria-hidden="true" className="size-3.5" />
              {t("bootstrap.soundChainNone")}
            </ToggleGroupItem>
          )}
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
          {SOUND_CHAIN_GROUPS.map((group) => (
            <div key={group.id} className="contents">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <SoundGlyphIcon className="size-3.5" glyph={group.glyph} />
                {t(`bootstrap.soundChainGroup.${group.id}`)}
              </span>
              <div className="flex flex-wrap gap-1">
                {group.chains.map((chain) => (
                  <ToggleGroupItem key={chain} className={SOUND_CHIP_CLASS} title={chain} value={chain}>
                    {t(`bootstrap.soundChainName.${chain}`)}
                  </ToggleGroupItem>
                ))}
              </div>
            </div>
          ))}
        </div>
      </ToggleGroup>
      {view.effective !== null && (
        <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground" title={view.description} data-testid="sound-chain-stages">
          <span>{t("bootstrap.soundChainPlays")}</span>
          {view.stages.map((stage, index) => (
            <span key={`${stage}-${index}`} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground/80">
              {stage}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
