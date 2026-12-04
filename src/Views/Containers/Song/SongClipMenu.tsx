import { PanelBottomOpen, Trash2 } from "lucide-react";
import { type MouseEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import { ScoreClipAddressParser } from "@/Domain/Transactions/Models/ScoreClipAddressParser";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/Views/Components/Ui/context-menu";
import type { SongClipMenuProps } from "@/Views/Models/Song/Interfaces/SongClipMenuProps";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

function clipAt(event: MouseEvent): ClipSelection | null
{
  const target = event.target instanceof Element ? event.target.closest("[data-cell-clip]") : null;
  const encoded = target?.getAttribute("data-cell-clip");

  return encoded === null || encoded === undefined ? null : (JSON.parse(encoded) as ClipSelection);
}

export function SongClipMenu({ onOpen, onRemove, children }: SongClipMenuProps)
{
  const { t } = useTranslation("home");
  const { locked } = useEditLock();
  const [clip, setClip] = useState<ClipSelection | null>(null);

  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        onContextMenu={(event) => {
          const target = clipAt(event);

          if (target === null) {
            event.preventDefault();

            return;
          }

          setClip(target);
        }}
      >
        {children}
      </ContextMenuTrigger>
      {clip !== null && (
        <ContextMenuContent data-testid="song-cell-menu">
          <ContextMenuItem onSelect={() => onOpen(clip)}>
            <PanelBottomOpen aria-hidden="true" />
            {t("bootstrap.boardOpenClip")}
          </ContextMenuItem>
          <ContextMenuItem className="items-start" disabled={locked} variant="destructive" onSelect={() => onRemove(clip)}>
            <Trash2 aria-hidden="true" className="mt-0.5" />
            <span className="flex flex-col gap-0.5">
              {t("bootstrap.boardDeleteClip", { address: ScoreClipAddressParser.format(clip) })}
              {clip.occurrence === null && <span className="text-xs text-muted-foreground">{t("bootstrap.boardDeleteClipShared", { section: clip.section })}</span>}
            </span>
          </ContextMenuItem>
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}
