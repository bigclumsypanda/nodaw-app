import { ArrowDown, ArrowUp, GripVertical, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";
import type { MixEffectSlotRowProps } from "@/Views/Models/Song/Interfaces/MixEffectSlotRowProps";
import { FxSlotSummary } from "@/Views/Models/Song/Models/FxSlotSummary";

export function MixEffectSlotRow({ slot, index, count, selected, disabled, onSelect, onBypass, onMove, onRemove, handle }: MixEffectSlotRowProps)
{
  const { t } = useTranslation("home");
  const own = FxSlotSummary.name(slot);
  const name = own === null ? t(`bootstrap.fx.kind.${slot.kind}`) : `${t(`bootstrap.fx.kind.${slot.kind}`)} · ${own}`;

  return (
    <div
      className={cn("flex items-center gap-1 rounded-md border px-1.5 py-1 transition-colors", selected ? "border-primary/60 bg-primary/5" : "border-transparent hover:bg-muted/60")}
      data-testid={`mix-fx-slot-${index}`}
    >
      {handle !== undefined && (
        <button
          ref={handle.ref}
          aria-label={t("bootstrap.fx.drag", { name })}
          className="cursor-grab touch-none text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-50"
          data-testid={`mix-fx-drag-${index}`}
          disabled={handle.disabled}
          type="button"
          {...handle.listeners}
        >
          <GripVertical aria-hidden className="size-3.5" />
        </button>
      )}
      <button
        aria-label={t("bootstrap.fx.select", { name })}
        className={cn("min-w-0 flex-1 truncate rounded-sm text-left text-xs transition-colors hover:text-primary", slot.bypass && "text-muted-foreground line-through")}
        type="button"
        onClick={onSelect}
      >
        <span className="mr-1 text-muted-foreground tabular-nums">{index + 1}</span>
        {name}
      </button>
      <Switch aria-label={t("bootstrap.fx.bypass", { name })} checked={!slot.bypass} disabled={disabled} size="sm" onCheckedChange={(on) => onBypass(!on)} />
      <Button aria-label={t("bootstrap.fx.moveUp", { name })} className="size-6" disabled={disabled || index === 0} size="icon" variant="ghost" onClick={() => onMove(-1)}>
        <ArrowUp aria-hidden className="size-3.5" />
      </Button>
      <Button aria-label={t("bootstrap.fx.moveDown", { name })} className="size-6" disabled={disabled || index === count - 1} size="icon" variant="ghost" onClick={() => onMove(1)}>
        <ArrowDown aria-hidden className="size-3.5" />
      </Button>
      <Button aria-label={t("bootstrap.fx.remove", { name })} className="size-6" data-testid={`mix-fx-remove-${index}`} disabled={disabled} size="icon" variant="ghost" onClick={onRemove}>
        <X aria-hidden className="size-3.5" />
      </Button>
    </div>
  );
}
