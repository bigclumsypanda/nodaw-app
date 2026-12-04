import { CircleOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import type { StoredWorkspaceFile } from "@/Application/Ports/Interfaces/StoredWorkspaceFile";
import type { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import { SONG_LEVEL_CREDITS, SONG_METADATA_LIMITS } from "@/Domain/Project/Config/SongMetadataConfig";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import type { SongMetadata } from "@/Domain/Project/Interfaces/SongMetadata";
import { SongCreditResolver } from "@/Domain/Project/Models/SongCreditResolver";
import { SongMetadataError } from "@/Domain/Project/Models/SongMetadataError";
import type { SongCreditField } from "@/Domain/Project/Types/SongCreditField";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";
import { MetadataEditorFrame } from "@/Views/Components/Projects/MetadataEditorFrame";
import { SongCreditFields } from "@/Views/Components/Projects/SongCreditFields";
import { Button } from "@/Views/Components/Ui/button";
import { Field, FieldLabel } from "@/Views/Components/Ui/field";
import { Input } from "@/Views/Components/Ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/Views/Components/Ui/tabs";
import { Textarea } from "@/Views/Components/Ui/textarea";
import type { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";
import { SongCovers } from "@/Views/Models/Song/Models/SongCovers";
import { useEditLock } from "@/Views/Providers/EditLock/edit-lock-context";

import { SongCoverPicker } from "./SongCoverPicker";

interface SongMetadataEditorProps
{
  readonly project: ProjectFile;
  readonly song: ProjectSong;
  readonly authorship: SongCredits;
  readonly service: SongMetadataService;
  readonly coverDrops: CoverDropChannel;
  readonly dropping: boolean;
  readonly onClose: () => void;
  readonly onEditAlbum: () => void;
}

export function SongMetadataEditor({ project, song, authorship, service, coverDrops, dropping, onClose, onEditAlbum }: SongMetadataEditorProps)
{
  const { t } = useTranslation("home");
  const editLock = useEditLock();
  const [draft, setDraft] = useState<SongMetadata>(song.metadata);
  const [pending, setPending] = useState<StoredWorkspaceFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() =>
    coverDrops.listen((paths) => {
      service.importDroppedCover(paths).then(setPending, (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
    }), [coverDrops, service]);

  const inherited = SongCreditResolver.resolve(project.metadata, null, authorship);
  const resolved = SongCreditResolver.resolve(project.metadata, draft, authorship);
  const year = draft.year ?? project.metadata.year ?? String(new Date().getFullYear());
  const copyright = resolved.copyright === undefined ? null : SongCreditResolver.copyright(resolved.copyright.value, year, resolved.artist?.value ?? null);
  const own = pending?.sha256 ?? SongCovers.sha(project, draft.cover);
  const set = (change: Partial<SongMetadata>): void => setDraft({ ...draft, ...change });
  const withoutCover = draft.excluded.filter((name) => name !== "cover");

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
      service.saveSong(song.id, draft, pending);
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
      className="rounded-b-lg border-t bg-muted/20 px-4 py-4"
      description={t("songMetadata.songDescription")}
      disabled={editLock.locked}
      error={error}
      testId="song-metadata-editor"
      title={t("songMetadata.songEditor")}
      cover={
        <SongCoverPicker
          disabled={editLock.locked}
          dropping={dropping}
          excluded={pending === null && draft.excluded.includes("cover")}
          inherited={SongCovers.sha(project, project.metadata.cover)}
          level="song"
          own={own}
          project={project}
          onChoose={(file) => {
            setPending(null);
            set({ cover: file.id, excluded: withoutCover });
          }}
          onClear={() => {
            setPending(null);
            set({ cover: null });
          }}
          onExclude={(leaveOut) => {
            setPending(null);
            set({ cover: null, excluded: leaveOut ? [...withoutCover, "cover"] : withoutCover });
          }}
          onPick={() => void pick()}
        />
      }
      onCancel={onClose}
      onSave={save}
    >
      <Tabs className="min-w-0 flex-1" defaultValue="credits">
        <TabsList>
          <TabsTrigger value="credits">{t("songMetadata.tabs.credits")}</TabsTrigger>
          <TabsTrigger value="release">{t("songMetadata.tabs.release")}</TabsTrigger>
          <TabsTrigger value="lyrics">{t("songMetadata.tabs.lyrics")}</TabsTrigger>
        </TabsList>
        <TabsContent className="flex min-h-56 flex-col gap-3 pt-1" value="credits">
          {!project.metadata.authorship && (
            <div className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground" data-testid="song-metadata-authorship-off">
              <CircleOff aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1">{t("songMetadata.authorshipOff")}</span>
              <Button className="h-6 px-2 text-xs" size="sm" type="button" variant="ghost" onClick={onEditAlbum}>{t("songMetadata.albumSettings")}</Button>
            </div>
          )}
          <SongCreditFields
            copyrightPreview={copyright}
            disabled={editLock.locked || !project.metadata.authorship}
            fields={SONG_LEVEL_CREDITS}
            idPrefix="song-metadata"
            inherited={inherited}
            excluded={draft.excluded.filter((name): name is SongCreditField => name !== "cover")}
            values={draft.credits}
            onChange={(field, value) => set({ credits: { ...draft.credits, [field]: value }, excluded: draft.excluded.filter((name) => name !== field) })}
            onExclude={(field, leaveOut) => set({ excluded: leaveOut ? [...draft.excluded, field] : draft.excluded.filter((name) => name !== field) })}
          />
        </TabsContent>
        <TabsContent className="grid min-h-56 content-start gap-x-4 gap-y-3 pt-1 sm:grid-cols-2" value="release">
          <Field>
            <FieldLabel className="text-xs" htmlFor="song-metadata-genre">{t("songMetadata.fields.genre")}</FieldLabel>
            <Input
              className="h-8"
              disabled={editLock.locked}
              id="song-metadata-genre"
              maxLength={SONG_METADATA_LIMITS.lineChars}
              placeholder={project.metadata.genre ?? t("songMetadata.placeholders.genre")}
              value={draft.genre ?? ""}
              onChange={(event) => set({ genre: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel className="text-xs" htmlFor="song-metadata-year">{t("songMetadata.fields.year")}</FieldLabel>
            <Input
              className="h-8 tabular-nums"
              disabled={editLock.locked}
              id="song-metadata-year"
              inputMode="numeric"
              maxLength={4}
              placeholder={project.metadata.year ?? String(new Date().getFullYear())}
              value={draft.year ?? ""}
              onChange={(event) => set({ year: event.target.value })}
            />
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel className="text-xs" htmlFor="song-metadata-isrc">{t("songMetadata.fields.isrc")}</FieldLabel>
            <Input
              className="h-8 font-mono uppercase"
              data-testid="song-metadata-isrc"
              disabled={editLock.locked}
              id="song-metadata-isrc"
              maxLength={15}
              placeholder="CC-XXX-YY-NNNNN"
              value={draft.isrc ?? ""}
              onChange={(event) => set({ isrc: event.target.value })}
            />
            <p className="text-[11px] text-muted-foreground">{t("songMetadata.isrcHint")}</p>
          </Field>
          <Field className="sm:col-span-2">
            <FieldLabel className="text-xs" htmlFor="song-metadata-comment">{t("songMetadata.fields.comment")}</FieldLabel>
            <Textarea
              className="min-h-20 text-sm"
              disabled={editLock.locked}
              id="song-metadata-comment"
              maxLength={SONG_METADATA_LIMITS.commentChars}
              value={draft.comment ?? ""}
              onChange={(event) => set({ comment: event.target.value })}
            />
          </Field>
        </TabsContent>
        <TabsContent className="flex min-h-56 flex-col gap-1.5 pt-1" value="lyrics">
          <Textarea
            aria-label={t("songMetadata.fields.lyrics")}
            className="min-h-64 flex-1 font-mono text-xs leading-relaxed"
            data-testid="song-metadata-lyrics"
            disabled={editLock.locked}
            maxLength={SONG_METADATA_LIMITS.lyricsChars}
            placeholder={t("songMetadata.placeholders.lyrics")}
            value={draft.lyrics ?? ""}
            onChange={(event) => set({ lyrics: event.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">{t("songMetadata.lyricsHint")}</p>
        </TabsContent>
      </Tabs>
    </MetadataEditorFrame>
  );
}
