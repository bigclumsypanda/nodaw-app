import { Copy, ImageIcon, Pencil, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import { useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { SoundSwapModel } from "@/Application/Audio/Models/SoundSwapModel";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ScoreParseMemo } from "@/Application/Songs/Models/ScoreParseMemo";
import { SongShapeStrip } from "@/Views/Components/Projects/SongShapeStrip";
import { Button } from "@/Views/Components/Ui/button";
import { cn } from "@/Views/Lib/Cn/cn";
import { DurationLabel } from "@/Views/Lib/Format/DurationLabel";
import { SECTION_HEADING_TEXT } from "@/Views/Models/App/Config/SectionHeadingText";
import type { SongDetailsProps } from "@/Views/Models/Song/Interfaces/SongDetailsProps";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useSongMetadata } from "@/Views/Providers/SongMetadata/song-metadata-context";

export function SongDetails({ song, score, active, last, actions }: SongDetailsProps)
{
  const { t, i18n } = useTranslation("home");
  const content = useContext(ContentContext)?.catalog ?? ContentCatalog.EMPTY;
  const editLock = useEditLock();
  const metadata = useSongMetadata();
  const date = (iso: string): string => (Number.isNaN(Date.parse(iso)) ? iso : new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }));

  const sounds = useMemo(() => {
    const parsed = ScoreParseMemo.parse(score);

    return new Map(song.tracks.map((track) => [track.name, SoundSwapModel.describe(parsed, track.name, content)]));
  }, [content, score, song.tracks]);

  const master = [song.profile, song.target].filter((value) => value !== null).join(" · ");

  const facts: readonly (readonly [string, string])[] = [
    [t("songs.facts.length"), DurationLabel.format(song.durationSeconds)],
    [t("songs.facts.tempo"), t("homePage.facts.tempo", { value: song.tempo })],
    [t("songs.facts.key"), song.key],
    [t("songs.facts.meter"), song.meter],
    [t("songs.facts.bars"), String(song.bars)],
    [t("songs.facts.sections"), String(song.sectionCount)],
    [t("songs.facts.variants"), String(song.variantCount)],
    [t("songs.facts.clips"), String(song.clipCount)],
    [t("songs.facts.controls"), String(song.macroCount)],
    [t("songs.facts.layers"), String(song.layerCount)],
    [t("songs.facts.master"), master === "" ? t("songs.facts.masterDefault") : master],
    [t("songs.facts.edited"), date(song.updatedAt)],
  ];

  return (
    <div className="grid animate-in gap-4 border-t px-3 py-3 fade-in-0 duration-150 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]" data-testid={`song-details-${song.id}`}>
      <div className="flex min-w-0 flex-col gap-3">
        <SongShapeStrip form={song.form} />
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs @xl:grid-cols-3 @5xl:grid-cols-4">
          {facts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 items-baseline justify-between gap-2 border-b border-dashed pb-1">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="truncate font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex min-w-0 flex-col gap-1.5">
        <h4 className={cn("text-[11px]", SECTION_HEADING_TEXT)}>{t("songs.tracks", { count: song.trackCount })}</h4>
        {song.tracks.length === 0 && <p className="text-xs text-muted-foreground">{t("homePage.noTracks")}</p>}
        <ul className="flex flex-col gap-1">
          {song.tracks.map((track) => {
            const sound = sounds.get(track.name) ?? null;

            return (
              <li key={track.name} className="flex min-w-0 items-center gap-2 text-xs">
                <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", SongRolePalette.tone(track.role).solid)} />
                <span className="w-24 shrink-0 truncate font-medium">{track.name}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground" title={track.sound}>
                  {sound?.name ?? (track.sound === "" ? t("bootstrap.boardNoSound") : track.sound)}
                  {sound?.pack === null || sound?.pack === undefined ? "" : ` · ${sound.pack}`}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2 @3xl:col-span-2">
        <Button
          data-testid={`song-open-${song.id}`}
          disabled={!active && editLock.agent}
          size="sm"
          type="button"
          variant={active ? "outline" : "default"}
          onClick={() => actions.open(song.id)}
        >
          <SquareArrowOutUpRight aria-hidden="true" />
          {t("songs.open")}
        </Button>
        <Button disabled={editLock.locked} size="sm" type="button" variant="outline" onClick={() => actions.duplicate(song.id)}>
          <Copy aria-hidden="true" />
          {t("songs.duplicate")}
        </Button>
        <Button disabled={editLock.locked} size="sm" type="button" variant="outline" onClick={() => actions.rename(song.id)}>
          <Pencil aria-hidden="true" />
          {t("songs.renameAction")}
        </Button>
        {metadata !== null && (
          <Button data-testid={`song-metadata-${song.id}`} size="sm" type="button" variant="outline" onClick={() => metadata.editSong(song.id)}>
            <ImageIcon aria-hidden="true" />
            {t("songs.metadata")}
          </Button>
        )}
        <Button className="text-destructive hover:text-destructive" disabled={last || editLock.locked} size="sm" type="button" variant="ghost" onClick={() => actions.remove(song.id)}>
          <Trash2 aria-hidden="true" />
          {t("songs.delete")}
        </Button>
      </div>
    </div>
  );
}
