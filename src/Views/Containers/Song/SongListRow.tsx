import { ArrowDown, ArrowUp, Copy, Download, Ellipsis, GripVertical, ImageIcon, Pause, Pencil, Play, SquareArrowOutUpRight, SquarePen, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { TrackLineup } from "@/Views/Components/Instruments/TrackLineup";
import { CoverArt } from "@/Views/Components/Projects/CoverArt";
import { SongShapeStrip } from "@/Views/Components/Projects/SongShapeStrip";
import { Badge } from "@/Views/Components/Ui/badge";
import { Button } from "@/Views/Components/Ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/Views/Components/Ui/dropdown-menu";
import { useCoverUrl } from "@/Views/Hooks/Song/useCoverUrl";
import { cn } from "@/Views/Lib/Cn/cn";
import { DurationLabel } from "@/Views/Lib/Format/DurationLabel";
import { RelativeTimeLabel } from "@/Views/Lib/Format/RelativeTimeLabel";
import { SONG_ROW_LINEUP } from "@/Views/Models/Song/Config/SongListConfig";
import type { SongListRowProps } from "@/Views/Models/Song/Interfaces/SongListRowProps";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useSongMetadata } from "@/Views/Providers/SongMetadata/song-metadata-context";
import { useSongsExport } from "@/Views/Providers/SongsExport/songs-export-context";

import { SongPlayProgress } from "./SongPlayProgress";

export function SongListRow({ song, cover, index, count, active, playing, expanded, editing, handle, telemetry, actions, onToggleExpanded, children }: SongListRowProps)
{
  const { t, i18n } = useTranslation("home");
  const editLock = useEditLock();
  const songsExport = useSongsExport();
  const metadata = useSongMetadata();
  const thumbnail = useCoverUrl(cover, 96);
  const nowPlaying = active && playing;
  const switchable = active || !editLock.agent;
  const empty = song.form.length === 0 && song.trackCount === 0;
  const edited = RelativeTimeLabel.format(song.updatedAt, i18n.language) ?? t("homePage.justNow");

  const facts = [
    DurationLabel.format(song.durationSeconds),
    t("homePage.facts.tempo", { value: song.tempo }),
    song.key,
    song.meter,
    t("homePage.tracks", { count: song.trackCount }),
  ].join(" · ");

  return (
    <div
      className={cn(
        "group/song rounded-lg border bg-card transition-colors",
        active ? "border-primary/40 bg-primary/5" : "hover:border-foreground/20 hover:bg-accent/30",
        editing && "border-primary/60 shadow-sm",
      )}
      data-active={active}
      data-testid={`song-row-${song.id}`}
    >
      <div className="relative grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-3 px-2 py-2 @2xl:grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,12rem)_auto]">
        <button
          aria-expanded={expanded}
          aria-label={t("songs.details", { name: song.name })}
          className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid={`song-row-toggle-${song.id}`}
          type="button"
          onClick={onToggleExpanded}
        />
        <button
          ref={handle.ref}
          aria-label={t("songs.reorder", { name: song.name })}
          className="relative z-10 flex h-8 w-5 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:cursor-default disabled:opacity-40"
          disabled={handle.disabled}
          type="button"
          {...handle.listeners}
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
        <Button
          aria-label={nowPlaying ? t("songs.pause", { name: song.name }) : t("songs.play", { name: song.name })}
          className="relative z-10 size-8 rounded-full"
          data-testid={`song-play-${song.id}`}
          disabled={empty || !switchable}
          size="icon"
          type="button"
          variant={active ? "default" : "outline"}
          onClick={() => actions.play(song.id)}
        >
          {nowPlaying ? <Pause className="fill-current" /> : <Play className="translate-x-px fill-current" />}
        </Button>
        <div className="pointer-events-none flex min-w-0 items-center gap-2.5">
          <span className="w-4 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
          <CoverArt alt={t("songMetadata.cover.alt")} className="w-10 rounded" url={thumbnail?.url ?? null} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold">{song.name}</span>
              {active && <Badge className="shrink-0" variant="secondary">{t("songs.inStudio")}</Badge>}
            </div>
            <span className="truncate text-xs text-muted-foreground tabular-nums">{empty ? t("songs.empty") : facts}</span>
          </div>
        </div>
        <div className="pointer-events-none hidden min-w-0 flex-col gap-1.5 @2xl:flex">
          <SongShapeStrip form={song.form} size="sm" />
          <TrackLineup className="pointer-events-auto overflow-hidden" max={SONG_ROW_LINEUP} testId={`song-row-lineup-${song.id}`} tracks={song.tracks} />
        </div>
        <div className="relative z-10 flex items-center gap-0.5">
          <span className="pointer-events-none hidden pr-2 text-xs text-muted-foreground @4xl:inline">{t("homePage.edited", { time: edited })}</span>
          {metadata !== null && (
            <TooltipIconButton
              aria-pressed={editing}
              className={cn(editing && "bg-accent text-foreground")}
              data-testid={`song-row-edit-${song.id}`}
              label={t("songs.metadata")}
              onClick={() => (editing ? metadata.close() : metadata.editSong(song.id))}
            >
              <SquarePen aria-hidden="true" />
            </TooltipIconButton>
          )}
          <TooltipIconButton data-testid={`song-row-open-${song.id}`} disabled={!switchable} label={t("songs.open")} onClick={() => actions.open(song.id)}>
            <SquareArrowOutUpRight aria-hidden="true" />
          </TooltipIconButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label={t("songs.menu", { name: song.name })} className="size-8" data-testid={`song-row-menu-${song.id}`} size="icon" type="button" variant="ghost">
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem disabled={!switchable} onSelect={() => actions.open(song.id)}>
                <SquareArrowOutUpRight aria-hidden="true" />
                {t("songs.open")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={editLock.locked} onSelect={() => actions.rename(song.id)}>
                <Pencil aria-hidden="true" />
                {t("songs.renameAction")}
              </DropdownMenuItem>
              {metadata !== null && (
                <DropdownMenuItem data-testid={`song-row-metadata-${song.id}`} onSelect={() => metadata.editSong(song.id)}>
                  <ImageIcon aria-hidden="true" />
                  {t("songs.metadata")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={editLock.locked} onSelect={() => actions.duplicate(song.id)}>
                <Copy aria-hidden="true" />
                {t("songs.duplicate")}
              </DropdownMenuItem>
              {songsExport !== null && (
                <DropdownMenuItem data-testid={`song-row-export-${song.id}`} onSelect={() => songsExport.open([song.id])}>
                  <Download aria-hidden="true" />
                  {t("songs.export")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={editLock.locked || index === 0} onSelect={() => actions.move(index, index - 1)}>
                <ArrowUp aria-hidden="true" />
                {t("songs.moveUp")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={editLock.locked || index === count - 1} onSelect={() => actions.move(index, index + 1)}>
                <ArrowDown aria-hidden="true" />
                {t("songs.moveDown")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                data-testid={`song-row-delete-${song.id}`}
                disabled={editLock.locked || count === 1}
                onSelect={() => actions.remove(song.id)}
              >
                <Trash2 aria-hidden="true" />
                {t("songs.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {active && (
        <div className="px-3 pb-2">
          <SongPlayProgress durationSeconds={song.durationSeconds} telemetry={telemetry} />
        </div>
      )}
      {expanded && children}
    </div>
  );
}
