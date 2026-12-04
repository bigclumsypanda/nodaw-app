import { LayoutGrid, Music2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/Views/Components/Ui/badge";
import type { ChatFocusChipsProps } from "@/Views/Models/Chat/Interfaces/ChatFocusChipsProps";

export function ChatFocusChips({ chips, onRemove }: ChatFocusChipsProps)
{
  const { t } = useTranslation("editor");

  if (chips.length === 0) {
    return null;
  }

  return (
    <div className="flex animate-in flex-wrap items-center gap-1.5 pb-1.5 fade-in-0 duration-150" data-testid="chat-focus-chips" data-tip-anchor="chat-focus" title={t("chat.focusHint")}>
      <span className="text-[10px] tracking-wide text-muted-foreground uppercase">{t("chat.focusLabel")}</span>
      {chips.map((chip) => {
        const Icon = chip.kind === "track" ? Music2 : LayoutGrid;

        return (
          <Badge key={chip.id} className="max-w-64 gap-1 pr-0.5" data-chip-kind={chip.kind} variant="secondary">
            <Icon aria-hidden="true" className="text-muted-foreground" />
            <span className="truncate" title={chip.label}>{chip.label}</span>
            {onRemove !== undefined && (
              <button
                aria-label={t("chat.focusRemove", { label: chip.label })}
                className="grid size-4 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                type="button"
                onClick={() => onRemove(chip)}
              >
                <X aria-hidden="true" className="size-3" />
              </button>
            )}
          </Badge>
        );
      })}
    </div>
  );
}
