import { AudioLines, FileWarning, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProjectFileSummary } from "@/Application/Home/Interfaces/ProjectFileSummary";
import type { SongSummary } from "@/Application/Songs/Interfaces/SongSummary";
import { TooltipIconButton } from "@/Views/Components/App/TooltipIconButton";
import { InstrumentChip } from "@/Views/Components/Instruments/InstrumentChip";
import { SongShapeStrip } from "@/Views/Components/Projects/SongShapeStrip";
import { cn } from "@/Views/Lib/Cn/cn";
import { DurationLabel } from "@/Views/Lib/Format/DurationLabel";
import { RelativeTimeLabel } from "@/Views/Lib/Format/RelativeTimeLabel";
import { HOME_INSTRUMENT_CHIPS, HOME_SONG_LINES } from "@/Views/Models/Home/Config/HomeSongLines";
import { RECENT_PROJECT_TINTS } from "@/Views/Models/Home/Config/RecentProjectTints";
import type { RecentProjectCardProps } from "@/Views/Models/Home/Interfaces/RecentProjectCardProps";
import { InstrumentTally } from "@/Views/Models/Instruments/Models/InstrumentTally";

function SongFacts({ song }: { readonly song: SongSummary })
{
  const { t } = useTranslation("home");

  const facts = [
    t("homePage.facts.tempo", { value: song.tempo }),
    song.key,
    song.meter,
    t("homePage.facts.duration", { value: DurationLabel.format(song.durationSeconds) }),
    t("homePage.facts.bars", { count: song.bars }),
    t("homePage.sections", { count: song.sectionCount }),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SongShapeStrip form={song.form} />
      <div className="flex flex-wrap gap-1.5">
        {facts.map((fact) => <span key={fact} className="rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums">{fact}</span>)}
      </div>
    </div>
  );
}

function SongLines({ songs }: { readonly songs: readonly SongSummary[] })
{
  const { t } = useTranslation("home");
  const shown = songs.slice(0, HOME_SONG_LINES);

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="recent-songs">
      {shown.map((song) => (
        <div key={song.id} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-xs">
          <span className="truncate font-medium">{song.name}</span>
          <SongShapeStrip form={song.form} size="sm" />
          <span className="text-muted-foreground tabular-nums">{DurationLabel.format(song.durationSeconds)} · {song.tempo} BPM · {song.key}</span>
        </div>
      ))}
      {songs.length > shown.length && <span className="text-xs text-muted-foreground">{t("homePage.moreSongs", { count: songs.length - shown.length })}</span>}
    </div>
  );
}

function SummaryDetails({ summary }: { readonly summary: ProjectFileSummary })
{
  const { t } = useTranslation("home");
  const [first] = summary.songs;
  const trackCount = summary.songs.reduce((sum, song) => sum + song.trackCount, 0);
  const layerCount = summary.songs.reduce((sum, song) => sum + song.layerCount, 0);
  const instruments = InstrumentTally.of(summary.songs.flatMap((song) => song.tracks));

  if (first === undefined || (summary.songs.length === 1 && first.form.length === 0 && first.trackCount === 0)) {
    return <p className="text-sm text-muted-foreground lg:col-span-2">{t("homePage.empty")}</p>;
  }

  return (
    <>
      {summary.songs.length === 1 ? <SongFacts song={first} /> : <SongLines songs={summary.songs} />}
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-xs text-muted-foreground">
          {[
            summary.songs.length > 1 ? t("homePage.songs", { count: summary.songs.length }) : null,
            t("homePage.tracks", { count: trackCount }),
            layerCount > 0 ? t("homePage.layers", { count: layerCount }) : null,
            summary.soundCount > 0 ? t("homePage.sounds", { count: summary.soundCount }) : null,
          ]
            .filter((part) => part !== null)
            .join(" · ")}
        </span>
        <div className="flex flex-wrap gap-1.5" data-testid="recent-instruments">
          {instruments.length === 0 && <span className="text-xs text-muted-foreground">{t("homePage.noTracks")}</span>}
          {instruments.slice(0, HOME_INSTRUMENT_CHIPS).map((entry) => <InstrumentChip key={entry.instrument} count={entry.count} instrument={entry.instrument} role={entry.role} />)}
          {instruments.length > HOME_INSTRUMENT_CHIPS && <span className="self-center text-xs text-muted-foreground tabular-nums">+{instruments.length - HOME_INSTRUMENT_CHIPS}</span>}
        </div>
      </div>
    </>
  );
}

export function RecentProjectCard({ recent, summary, disabled, onOpen, onRemove }: RecentProjectCardProps)
{
  const { t, i18n } = useTranslation("home");
  const title = summary?.status === "ready" ? summary.summary.name : (recent.title ?? recent.fileName);
  const tintIndex = [...recent.documentId].reduce((sum, character) => sum + character.charCodeAt(0), 0) % RECENT_PROJECT_TINTS.length;
  const unavailable = summary?.status === "unavailable";

  const when = (iso: string): string => RelativeTimeLabel.format(iso, i18n.language) ?? t("homePage.justNow");

  return (
    <div
      className={cn(
        "group/recent relative grid items-center gap-x-6 gap-y-3 rounded-lg border bg-card p-4 shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/30 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)_minmax(0,18rem)]",
        unavailable && "opacity-70",
      )}
      data-testid={`recent-${recent.documentId}`}
    >
      <button
        aria-label={title}
        className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
        disabled={disabled}
        type="button"
        onClick={() => onOpen(recent)}
      />
      <div className="pointer-events-none flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className={cn("flex size-12 shrink-0 items-center justify-center rounded-lg", unavailable ? "bg-muted text-muted-foreground" : RECENT_PROJECT_TINTS[tintIndex])}>
          {unavailable ? <FileWarning className="size-5" /> : <AudioLines className="size-5" />}
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-base font-semibold">{title}</span>
          <span className="truncate text-xs text-muted-foreground" title={recent.filePath}>{recent.filePath}</span>
          <span className="truncate text-xs text-muted-foreground">
            {t("homePage.opened", { time: when(recent.openedAt) })} · {t("homePage.openCount", { count: recent.openCount })}
          </span>
          {recent.editedAt !== null && <span className="truncate text-xs text-muted-foreground">{t("homePage.edited", { time: when(recent.editedAt) })}</span>}
        </div>
      </div>
      <div className="pointer-events-none contents">
        {summary === undefined && (
          <div className="flex flex-col gap-2 lg:col-span-2" aria-label={t("homePage.loading")} role="status">
            <span className="h-7 animate-pulse rounded-md bg-muted" />
            <span className="h-5 w-2/3 animate-pulse rounded-md bg-muted" />
          </div>
        )}
        {unavailable && <p className="text-sm text-muted-foreground lg:col-span-2">{t("homePage.unavailable")}</p>}
        {summary?.status === "ready" && <SummaryDetails summary={summary.summary} />}
      </div>
      <TooltipIconButton
        className="absolute top-3 right-3 z-10 size-7 bg-card/90 text-muted-foreground opacity-0 transition-opacity group-focus-within/recent:opacity-100 group-hover/recent:opacity-100"
        label={t("homePage.remove", { name: title })}
        onClick={() => onRemove(recent)}
      >
        <X aria-hidden="true" />
      </TooltipIconButton>
    </div>
  );
}
