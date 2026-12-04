import { Check, ChevronDown, Copy, ImageIcon, ListMusic, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { DurationLabel } from "@/Views/Lib/Format/DurationLabel";
import type { AppTitleBarSongs } from "@/Views/Models/App/Interfaces/AppTitleBarSongs";
import type { TitleBarMenuControl } from "@/Views/Models/App/Interfaces/TitleBarMenuControl";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useSongMetadata } from "@/Views/Providers/SongMetadata/song-metadata-context";

export function SongSwitcherMenu({ songs, busy, menu }: { readonly songs: AppTitleBarSongs; readonly busy: boolean; readonly menu?: TitleBarMenuControl })
{
  const { t } = useTranslation("home");
  const editLock = useEditLock();
  const metadata = useSongMetadata();
  const activeIndex = songs.items.findIndex((song) => song.id === songs.activeId);
  const active = songs.items[activeIndex];
  const position = { index: activeIndex + 1, count: songs.items.length };
  const editable = !busy && !editLock.locked;

  return (
    <DropdownMenu {...menu}>
      <DropdownMenuTrigger asChild>
        <Button aria-label={t("songs.switcher")} className="h-8 min-w-0 gap-2 px-2 font-medium" data-testid="song-menu" type="button" variant="ghost">
          <span className="max-w-56 truncate">{active?.name ?? ""}</span>
          {songs.items.length > 1 && activeIndex >= 0 && (
            <span className="rounded bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums" data-testid="song-menu-position" title={t("songs.positionTitle", position)}>
              {t("songs.position", position)}
            </span>
          )}
          <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel className="text-xs text-muted-foreground">{t("songs.switcherTitle")}</DropdownMenuLabel>
        {editLock.agent && <p className="px-2 pb-1 text-xs text-muted-foreground" data-testid="song-menu-agent">{t("editLock.agentSongs")}</p>}
        <div className="max-h-80 overflow-y-auto">
          {songs.items.map((song) => (
            <DropdownMenuItem
              key={song.id}
              data-testid={`song-menu-item-${song.id}`}
              disabled={editLock.agent && song.id !== songs.activeId}
              onSelect={() => songs.onActivate(song.id)}
            >
              <Check aria-hidden="true" className={song.id === songs.activeId ? "opacity-100" : "opacity-0"} />
              <span className="min-w-0 flex-1 truncate">{song.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{DurationLabel.format(song.durationSeconds)}</span>
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="song-menu-new" disabled={!editable} onSelect={songs.onCreate}>
          <Plus aria-hidden="true" />
          {t("songs.new")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!editable} onSelect={songs.onDuplicate}>
          <Copy aria-hidden="true" />
          {t("songs.duplicate")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!editable} onSelect={songs.onRename}>
          <Pencil aria-hidden="true" />
          {t("songs.renameAction")}
        </DropdownMenuItem>
        {metadata !== null && active !== undefined && (
          <DropdownMenuItem data-testid="song-menu-metadata" onSelect={() => metadata.editSong(active.id)}>
            <ImageIcon aria-hidden="true" />
            {t("songs.metadata")}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={!editable || songs.items.length === 1} onSelect={songs.onRemove}>
          <Trash2 aria-hidden="true" />
          {t("songs.delete")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem data-testid="song-menu-all" onSelect={songs.onShowAll}>
          <ListMusic aria-hidden="true" />
          {t("songs.showAll")}
          <DropdownMenuShortcut>Ctrl+PgUp/PgDn</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
