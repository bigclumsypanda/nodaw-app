import { Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { StoredWorkspaceFile } from "@/Application/Ports/Interfaces/StoredWorkspaceFile";
import type { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import { EMPTY_PROJECT_METADATA } from "@/Domain/Project/Config/EmptyMetadataConfig";
import { ALBUM_LEVEL_CREDITS, SONG_METADATA_LIMITS } from "@/Domain/Project/Config/SongMetadataConfig";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectMetadata } from "@/Domain/Project/Interfaces/ProjectMetadata";
import { SongCreditResolver } from "@/Domain/Project/Models/SongCreditResolver";
import { SongMetadataError } from "@/Domain/Project/Models/SongMetadataError";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";
import { MetadataEditorFrame } from "@/Views/Components/Projects/MetadataEditorFrame";
import { SongCreditFields } from "@/Views/Components/Projects/SongCreditFields";
import { Button } from "@/Views/Components/Ui/button";
import { Field, FieldLabel } from "@/Views/Components/Ui/field";
import { Input } from "@/Views/Components/Ui/input";
import { Switch } from "@/Views/Components/Ui/switch";
import { cn } from "@/Views/Lib/Cn/cn";
import { SECTION_HEADING_TEXT } from "@/Views/Models/App/Config/SectionHeadingText";
import type { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";
import { SongCovers } from "@/Views/Models/Song/Models/SongCovers";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SongCoverPicker } from "./SongCoverPicker";

interface AlbumMetadataEditorProps
{
  readonly project: ProjectFile;
  readonly authorship: SongCredits;
  readonly service: SongMetadataService;
  readonly coverDrops: CoverDropChannel;
  readonly dropping: boolean;
  readonly onClose: () => void;
  readonly onOpenSettings: () => void;
}

export function AlbumMetadataEditor({ project, authorship, service, coverDrops, dropping, onClose, onOpenSettings }: AlbumMetadataEditorProps)
{
  const { t } = useTranslation("home");
  const editLock = useEditLock();
  const [draft, setDraft] = useState<ProjectMetadata>(project.metadata);
  const [pending, setPending] = useState<StoredWorkspaceFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() =>
    coverDrops.listen((paths) => {
      service.importDroppedCover(paths).then(setPending, (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
    }), [coverDrops, service]);

  const set = (change: Partial<ProjectMetadata>): void => setDraft({ ...draft, ...change });
  const own = pending?.sha256 ?? SongCovers.sha(project, draft.cover);
  const resolved = SongCreditResolver.resolve({ ...draft, authorship: true }, null, authorship);
  const ownAlbumArtist = (authorship.albumArtist?.trim() ?? "") !== "";
  const fallbackArtist = ownAlbumArtist || resolved.artist === undefined ? {} : { albumArtist: { value: resolved.artist.value, from: resolved.artist.from } };
  const inherited = { ...SongCreditResolver.resolve(EMPTY_PROJECT_METADATA, null, authorship), ...fallbackArtist };
  const year = draft.year ?? String(new Date().getFullYear());
  const copyright = resolved.copyright === undefined ? null : SongCreditResolver.copyright(resolved.copyright.value, year, resolved.artist?.value ?? null);

  const pick = async (): Promise<void> => {
    try {
      const picked = await service.pickCover();

      if (picked !== null) {
        setPending(picked);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const save = (): void => {
    try {
      service.saveProject(draft, pending);
      onClose();
    } catch (failure) {
      if (!(failure instanceof SongMetadataError)) {
        throw failure;
      }

      setError(failure.message);
    }
  };

  return (
    <MetadataEditorFrame
      className="rounded-lg border bg-muted/20 p-4"
      description={t("songMetadata.albumDescription")}
      disabled={editLock.locked}
      error={error}
      testId="album-metadata-editor"
      title={t("songMetadata.albumTitle")}
      cover={
        <SongCoverPicker
          disabled={editLock.locked}
          dropping={dropping}
          inherited={null}
          level="album"
          own={own}
          project={project}
          onChoose={(file) => {
            setPending(null);
            set({ cover: file.id });
          }}
          onClear={() => {
            setPending(null);
            set({ cover: null });
          }}
          onPick={() => void pick()}
        />
      }
      onCancel={onClose}
      onSave={save}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_minmax(0,6rem)]">
          <Field>
            <FieldLabel className="text-xs" htmlFor="album-metadata-album">{t("songMetadata.fields.album")}</FieldLabel>
            <Input
              autoFocus
              className="h-8"
              data-testid="album-metadata-album"
              disabled={editLock.locked}
              id="album-metadata-album"
              maxLength={SONG_METADATA_LIMITS.lineChars}
              placeholder={project.name}
              value={draft.album ?? ""}
              onChange={(event) => set({ album: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel className="text-xs" htmlFor="album-metadata-genre">{t("songMetadata.fields.genre")}</FieldLabel>
            <Input
              className="h-8"
              disabled={editLock.locked}
              id="album-metadata-genre"
              maxLength={SONG_METADATA_LIMITS.lineChars}
              placeholder={t("songMetadata.placeholders.genre")}
              value={draft.genre ?? ""}
              onChange={(event) => set({ genre: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel className="text-xs" htmlFor="album-metadata-year">{t("songMetadata.fields.year")}</FieldLabel>
            <Input
              className="h-8 tabular-nums"
              disabled={editLock.locked}
              id="album-metadata-year"
              inputMode="numeric"
              maxLength={4}
              placeholder={String(new Date().getFullYear())}
              value={draft.year ?? ""}
              onChange={(event) => set({ year: event.target.value })}
            />
          </Field>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border p-3">
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h4 className={cn("text-[11px]", SECTION_HEADING_TEXT)}>{t("songMetadata.authorship")}</h4>
              <p className="text-xs text-muted-foreground">{draft.authorship ? t("songMetadata.authorshipOnHint") : t("songMetadata.authorshipOffHint")}</p>
            </div>
            <Switch
              aria-label={t("songMetadata.authorshipSwitch")}
              checked={draft.authorship}
              data-testid="album-metadata-authorship"
              disabled={editLock.locked}
              size="sm"
              onCheckedChange={(authorship) => set({ authorship })}
            />
          </div>
          <div className={cn("transition-opacity duration-150", !draft.authorship && "pointer-events-none opacity-40")}>
            <SongCreditFields
              copyrightPreview={draft.authorship ? copyright : null}
              disabled={editLock.locked || !draft.authorship}
              fields={ALBUM_LEVEL_CREDITS}
              idPrefix="album-metadata"
              inherited={inherited}
              excluded={draft.excluded}
              values={draft.credits}
              onChange={(field, value) => set({ credits: { ...draft.credits, [field]: value }, excluded: draft.excluded.filter((name) => name !== field) })}
              onExclude={(field, leaveOut) => set({ excluded: leaveOut ? [...draft.excluded, field] : draft.excluded.filter((name) => name !== field) })}
            />
          </div>
          <Button className="self-start px-0 text-xs text-muted-foreground" size="sm" type="button" variant="link" onClick={onOpenSettings}>
            <Settings aria-hidden="true" className="size-3.5" />
            {t("songMetadata.editDefaults")}
          </Button>
        </div>
      </div>
    </MetadataEditorFrame>
  );
}
