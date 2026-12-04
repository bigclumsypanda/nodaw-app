import { Plus } from "lucide-react";
import { memo } from "react";
import { useTranslation } from "react-i18next";

import { Switch } from "@/Views/Components/Ui/switch";
import { useEffectsFocus } from "@/Views/Hooks/Song/useEffectsFocus";
import { cn } from "@/Views/Lib/Cn/cn";
import type { SongTrackEffectsProps } from "@/Views/Models/Song/Interfaces/SongTrackEffectsProps";
import { FxChainEdits } from "@/Views/Models/Song/Models/FxChainEdits";
import { FxSlotSummary } from "@/Views/Models/Song/Models/FxSlotSummary";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SongEffectDetail } from "./SongEffectDetail";

export const SongTrackEffects = memo(function SongTrackEffects({ track, effects, focus, onEffects }: SongTrackEffectsProps) {
  const { t } = useTranslation("home");
  const { agent } = useEditLock();
  const open = useEffectsFocus(focus);
  const picked = open?.target === track ? open.slot : null;

  if (effects.length === 0) {
    return (
      <div className="flex flex-col pt-0.5" data-track-control>
        <button
          className={cn(
            "flex h-6 items-center gap-1.5 rounded-md border border-dashed px-2 text-xs text-muted-foreground transition-colors outline-none hover:border-foreground/25 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
            picked !== null && "border-primary/50 bg-primary/10 text-foreground",
          )}
          data-testid={`song-track-effects-add-${track}`}
          disabled={agent}
          type="button"
          onClick={() => focus.show(track, -1)}
        >
          <Plus aria-hidden="true" className="size-3.5" />
          {t("bootstrap.fx.add")}
        </button>
      </div>
    );
  }

  return (
    <ul
      aria-label={t("bootstrap.fx.trackEffects", { track })}
      className="flex flex-col gap-0.5 pt-0.5"
      data-testid={`song-track-effects-${track}`}
      data-tip-anchor="track-effects"
      data-tip-key={track}
      data-track-control
    >
      {effects.map((slot, index) => {
        const name = FxSlotSummary.name(slot) ?? t(`bootstrap.fx.kind.${slot.kind}`);
        const on = !slot.bypass;

        return (
          <li
            key={`${slot.kind}-${index}`}
            className={cn("flex h-6 items-center gap-1.5 rounded-md border bg-background pr-1.5 shadow-xs transition-colors", picked === index && "border-primary/50 bg-primary/10")}
          >
            <button
              aria-label={t("bootstrap.fx.editEffect", { name })}
              className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-l-md pl-2 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              data-testid={`song-track-effect-${track}-${index}`}
              type="button"
              onClick={() => focus.show(track, index)}
            >
              <span className={cn("max-w-[55%] shrink-0 truncate font-medium text-foreground", !on && "text-muted-foreground line-through")}>{name}</span>
              <SongEffectDetail slot={slot} />
            </button>
            <Switch
              aria-label={t("bootstrap.fx.effectOn", { name })}
              checked={on}
              data-testid={`song-track-effect-switch-${track}-${index}`}
              disabled={agent}
              size="sm"
              onCheckedChange={(checked) => onEffects([FxChainEdits.command(track, FxChainEdits.changed(effects, index, { bypass: !checked }))])}
            />
          </li>
        );
      })}
    </ul>
  );
});
