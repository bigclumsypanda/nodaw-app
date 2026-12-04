import { Pin, PinOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { ToggleGroup, ToggleGroupItem } from "@/Views/Components/Ui/toggle-group";
import { cn } from "@/Views/Lib/Cn/cn";
import type { TransportAuditionProps } from "@/Views/Models/Song/Interfaces/TransportAuditionProps";

export function TransportAudition({ state, canPin, onTogglePin, onPlaySide }: TransportAuditionProps)
{
  const { t } = useTranslation("home");
  const side = state.comparing ? "a" : "b";

  return (
    <div className="flex shrink-0 items-center gap-1" data-testid="transport-audition">
      <TooltipIconButton
        aria-pressed={state.pinned}
        className={cn("size-8", state.pinned && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary")}
        data-testid="transport-pin"
        disabled={!canPin && !state.pinned}
        label={state.pinned ? t("bootstrap.audition.unpin") : t("bootstrap.audition.pin")}
        onClick={onTogglePin}
      >
        {state.pinned ? <PinOff /> : <Pin />}
      </TooltipIconButton>
      <ToggleGroup
        aria-label={t("bootstrap.audition.label")}
        className="h-7"
        disabled={!state.available}
        size="sm"
        type="single"
        value={side}
        variant="outline"
        onValueChange={(value) => (value === "a" || value === "b") && value !== side && onPlaySide(value)}
      >
        <ToggleGroupItem
          className={cn("h-7 w-7 px-0 text-xs font-semibold", state.comparing && "data-[state=on]:bg-warning/20 data-[state=on]:text-foreground")}
          data-testid="transport-audition-a"
          title={state.pinned ? t("bootstrap.audition.aPinned") : t("bootstrap.audition.aPrevious")}
          value="a"
        >
          A
        </ToggleGroupItem>
        <ToggleGroupItem className="h-7 w-7 px-0 text-xs font-semibold" data-testid="transport-audition-b" title={t("bootstrap.audition.b")} value="b">
          B
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
