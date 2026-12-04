import { Disc3 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { DEFAULT_AUTHORSHIP_PREFERENCE } from "@/Application/Preferences/Config/AuthorshipPreferenceConfig";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { SongCreditResolver } from "@/Domain/Project/Models/SongCreditResolver";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";
import { CoverArt } from "@/Views/Components/Projects/CoverArt";
import { Button } from "@/Views/Components/Ui/button";
import { useCoverUrl } from "@/Views/Hooks/Song/useCoverUrl";
import { SongCovers } from "@/Views/Models/Song/Models/SongCovers";
import { usePreferences } from "@/Views/Providers/Preferences/preferences-context";
import { useSongMetadata } from "@/Views/Providers/SongMetadata/song-metadata-context";

export function SongsExportTagSummary({ project, disabled, onEdit }: { readonly project: ProjectFile; readonly disabled: boolean; readonly onEdit: () => void })
{
  const { t } = useTranslation("home");
  const preferences = usePreferences();
  const metadata = useSongMetadata();
  const [authorship, setAuthorship] = useState<SongCredits>(DEFAULT_AUTHORSHIP_PREFERENCE.credits);
  const cover = SongCovers.sha(project, project.metadata.cover);
  const thumbnail = useCoverUrl(cover, 96);

  useEffect(() => {
    let live = true;

    void preferences.getAuthorship().then((stored) => live && setAuthorship(stored.credits));

    return () => {
      live = false;
    };
  }, [preferences]);

  const credits = SongCreditResolver.resolve(project.metadata, null, authorship);
  const artist = credits.albumArtist?.value ?? credits.artist?.value ?? null;
  const covered = cover !== null || project.songs.some((song) => SongCovers.sha(project, song.metadata.cover) !== null);
  const album = project.metadata.album ?? project.name;
  const summary = [artist === null ? album : `${artist} — ${album}`, ...(covered ? [t("songsExport.tagsCover")] : [])].join(" · ");

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-md border bg-muted/30 p-2" data-testid="songs-export-tags">
      <CoverArt alt={t("songMetadata.cover.alt")} className="w-10 rounded" url={thumbnail?.url ?? null} />
      <p className="min-w-0 flex-1 truncate text-xs" title={summary}>
        {project.metadata.authorship ? t("songsExport.tags", { summary }) : t("songsExport.tagsNoCredits")}
      </p>
      {metadata !== null && (
        <Button className="h-7 shrink-0 text-xs" disabled={disabled} size="sm" type="button" variant="ghost" onClick={onEdit}>
          <Disc3 aria-hidden="true" />
          {t("songsExport.editTags")}
        </Button>
      )}
    </div>
  );
}
