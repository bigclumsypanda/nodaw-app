import { Disc3, Download, ListMusic, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { SongSummarizer } from "@/Application/Songs/Models/SongSummarizer";
import { SongCreditResolver } from "@/Domain/Project/Models/SongCreditResolver";
import { InspectorSection } from "@/Views/Components/App/InspectorSection";
import { WorkspacePage } from "@/Views/Components/App/WorkspacePage";
import { CoverArt } from "@/Views/Components/Projects/CoverArt";
import { Button } from "@/Views/Components/Ui/button";
import { AlbumMetadataEditor } from "@/Views/Containers/Song/AlbumMetadataEditor";
import { EditLockChip } from "@/Views/Containers/Song/EditLockChip";
import { SongDetails } from "@/Views/Containers/Song/SongDetails";
import { SongListRow } from "@/Views/Containers/Song/SongListRow";
import { SongMetadataEditor } from "@/Views/Containers/Song/SongMetadataEditor";
import { SongsExportPanel } from "@/Views/Containers/Song/SongsExportPanel";
import { SongSortableItem } from "@/Views/Containers/Song/SongSortableItem";
import { SongSortableList } from "@/Views/Containers/Song/SongSortableList";
import { useCoverUrl } from "@/Views/Hooks/Song/useCoverUrl";
import { usePlaybackPlaying } from "@/Views/Hooks/Song/usePlaybackPlaying";
import { DurationLabel } from "@/Views/Lib/Format/DurationLabel";
import type { SongsPageProps } from "@/Views/Models/Song/Interfaces/SongsPageProps";
import { SongCovers } from "@/Views/Models/Song/Models/SongCovers";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";
import { useSongMetadata } from "@/Views/Providers/SongMetadata/song-metadata-context";
import { useSongsExport } from "@/Views/Providers/SongsExport/songs-export-context";

export function SongsPage({ project, activeSongId, telemetry, soundCount, actions, onCreate }: SongsPageProps)
{
  const { t } = useTranslation("home");
  const playing = usePlaybackPlaying(telemetry);
  const editLock = useEditLock();
  const songsExport = useSongsExport();
  const metadata = useSongMetadata();
  const albumCover = SongCovers.sha(project, project.metadata.cover);
  const albumThumbnail = useCoverUrl(albumCover, 128);
  const albumCredits = SongCreditResolver.resolve(project.metadata, null, metadata?.authorship ?? {});
  const albumArtist = albumCredits.albumArtist?.value ?? albumCredits.artist?.value ?? null;
  const editing = metadata?.editing ?? null;
  const exportRequest = songsExport?.request ?? null;
  const exporting = exportRequest !== null;
  const editingSong = editing !== null && editing !== "album" ? editing.song : null;
  const [expanded, setExpanded] = useState<string | null>(null);
  const reloadAuthorship = metadata?.reloadAuthorship;

  useEffect(() => reloadAuthorship?.(), [reloadAuthorship]);
  const summaries = useMemo(() => project.songs.map((song) => SongSummarizer.summarize(song)), [project.songs]);
  const ids = useMemo(() => summaries.map((summary) => summary.id), [summaries]);
  const seconds = summaries.reduce((sum, summary) => sum + summary.durationSeconds, 0);
  const tracks = summaries.reduce((sum, summary) => sum + summary.trackCount, 0);

  const totals = [
    t("homePage.songs", { count: summaries.length }),
    t("songs.totalLength", { value: DurationLabel.format(seconds) }),
    t("homePage.tracks", { count: tracks }),
    ...(soundCount > 0 ? [t("homePage.sounds", { count: soundCount })] : []),
  ];

  return (
    <WorkspacePage description={t("shell.pages.songs.description")} icon={ListMusic} testId="songs-page" title={t("shell.pages.songs.title")}>
      <InspectorSection
        actions={
          <div className="flex min-w-0 items-center gap-2">
            <EditLockChip />
            {metadata !== null && (
              <Button
                aria-pressed={editing === "album"}
                data-testid="songs-album"
                size="sm"
                type="button"
                variant={editing === "album" ? "secondary" : "outline"}
                onClick={() => (editing === "album" ? metadata.close() : metadata.editAlbum())}
              >
                <Disc3 aria-hidden="true" />
                {t("songs.album")}
              </Button>
            )}
            {songsExport !== null && (
              <Button
                aria-pressed={exporting}
                data-testid="songs-export"
                size="sm"
                type="button"
                variant={exporting ? "secondary" : "outline"}
                onClick={() => (exporting ? songsExport.close() : songsExport.open())}
              >
                <Download aria-hidden="true" />
                {t("songsExport.title")}
              </Button>
            )}
            <Button data-testid="songs-new" disabled={editLock.locked} size="sm" type="button" onClick={onCreate}>
              <Plus aria-hidden="true" />
              {t("songs.new")}
            </Button>
          </div>
        }
        density="comfortable"
        title={project.name}
      >
        <div className="flex min-w-0 items-center gap-4">
          {metadata !== null && (
            <button
              aria-label={t("songs.album")}
              className="group/album relative shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="songs-album-cover"
              type="button"
              onClick={() => metadata.editAlbum()}
            >
              <CoverArt alt={t("songMetadata.cover.alt")} className="w-16 shadow-sm transition-transform duration-150 group-hover/album:scale-[1.03]" url={albumThumbnail?.url ?? null} />
            </button>
          )}
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-base font-semibold" data-testid="songs-album-name">{project.metadata.album ?? project.name}</span>
              {albumArtist !== null && <span className="truncate text-sm text-muted-foreground">{t("songMetadata.row.by", { artist: albumArtist })}</span>}
            </div>
            <div className="flex flex-wrap gap-1.5" data-testid="songs-totals">
              {totals.map((fact) => <span key={fact} className="rounded-md border px-2 py-0.5 text-xs font-medium tabular-nums">{fact}</span>)}
            </div>
          </div>
        </div>
        {metadata !== null && editing === "album" && (
          <AlbumMetadataEditor
            authorship={metadata.authorship}
            coverDrops={metadata.coverDrops}
            dropping={metadata.dropping}
            project={project}
            service={metadata.service}
            onClose={metadata.close}
            onOpenSettings={metadata.openSettings}
          />
        )}
        {songsExport !== null && exportRequest !== null && (
          <SongsExportPanel
            key={exportRequest.key}
            preselected={exportRequest.songIds}
            project={project}
            run={songsExport.run}
            songs={project.songs}
            onClose={songsExport.close}
            {...(metadata === null ? {} : { onEditAlbum: metadata.editAlbum })}
          />
        )}
        <SongSortableList axis="y" className="@container flex flex-col gap-1.5" ids={ids} onMove={actions.move}>
          {summaries.map((summary, index) => (
            <SongSortableItem key={summary.id} className="rounded-lg" id={summary.id}>
              {(handle) => (
                <SongListRow
                  actions={actions}
                  cover={project.songs[index] === undefined ? null : SongCovers.of(project, project.songs[index])}
                  active={summary.id === activeSongId}
                  count={summaries.length}
                  editing={editingSong === summary.id}
                  expanded={expanded === summary.id || editingSong === summary.id}
                  handle={handle}
                  index={index}
                  playing={playing}
                  song={summary}
                  telemetry={telemetry}
                  onToggleExpanded={() => {
                    if (editingSong === summary.id) {
                      metadata?.close();
                      setExpanded(null);
                    } else {
                      setExpanded((current) => (current === summary.id ? null : summary.id));
                    }
                  }}
                >
                  {metadata !== null && editingSong === summary.id && project.songs[index] !== undefined && (
                    <SongMetadataEditor
                      authorship={metadata.authorship}
                      coverDrops={metadata.coverDrops}
                      dropping={metadata.dropping}
                      project={project}
                      service={metadata.service}
                      song={project.songs[index]}
                      onClose={metadata.close}
                      onEditAlbum={metadata.editAlbum}
                    />
                  )}
                  {editingSong !== summary.id && (
                    <SongDetails
                      actions={actions}
                      active={summary.id === activeSongId}
                      last={summaries.length === 1}
                      score={project.songs[index]?.score ?? ""}
                      song={summary}
                    />
                  )}
                </SongListRow>
              )}
            </SongSortableItem>
          ))}
        </SongSortableList>
      </InspectorSection>
    </WorkspacePage>
  );
}
