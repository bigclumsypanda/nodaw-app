import { ImageOff, ImagePlus, Images, Trash2, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { SongMetadataRules } from "@/Domain/Project/Models/SongMetadataRules";
import { CoverArt } from "@/Views/Components/Projects/CoverArt";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/Views/Components/Ui/dropdown-menu";
import { useCoverUrl } from "@/Views/Hooks/Song/useCoverUrl";
import { cn } from "@/Views/Lib/Cn/cn";
import { CoverHint } from "@/Views/Models/Song/Models/CoverHint";

import { SongCoverFileItem } from "./SongCoverFileItem";

interface SongCoverPickerProps
{
  readonly project: ProjectFile;
  readonly own: string | null;
  readonly inherited: string | null;
  readonly level: "song" | "album";
  readonly dropping: boolean;
  readonly disabled: boolean;
  readonly excluded?: boolean;
  readonly onPick: () => void;
  readonly onChoose: (file: WorkspaceFile) => void;
  readonly onClear: () => void;
  readonly onExclude?: (leaveOut: boolean) => void;
}

export function SongCoverPicker({ project, own, inherited: albumCover, level, dropping, disabled, excluded = false, onPick, onChoose, onClear, onExclude }: SongCoverPickerProps)
{
  const { t } = useTranslation("home");
  const inherited = excluded ? null : albumCover;
  const shown = own ?? inherited;
  const thumbnail = useCoverUrl(shown, 320);
  const pictures = project.files.filter((file) => SongMetadataRules.isCover(project.files, file.id));
  const hint = own === null || thumbnail === null ? null : CoverHint.of(thumbnail.width, thumbnail.height);
  const toAlbum = level === "song" && inherited !== null;
  const albumHint = shown !== null && level === "song" ? t("songMetadata.cover.fromAlbum") : t("songMetadata.cover.empty");
  const emptyHint = excluded ? t("songMetadata.cover.leftOut") : albumHint;

  return (
    <div className="flex w-44 shrink-0 flex-col gap-2" data-file-drop="cover" data-testid={`cover-picker-${level}`}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <button
            aria-label={shown === null ? t("songMetadata.cover.add") : t("songMetadata.cover.change")}
            className={cn(
              "group/cover relative rounded-lg outline-none transition-shadow duration-150 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
              dropping && "ring-2 ring-primary ring-offset-2 ring-offset-background",
            )}
            data-testid={`cover-picker-${level}-trigger`}
            type="button"
          >
            <CoverArt alt={t("songMetadata.cover.alt")} className="w-44 rounded-lg" inherited={own === null} url={thumbnail?.url ?? null} />
            <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 rounded-b-lg bg-gradient-to-t from-black/70 to-transparent px-2 pt-6 pb-2 text-xs font-medium text-white opacity-0 transition-opacity duration-150 group-hover/cover:opacity-100 group-focus-visible/cover:opacity-100">
              <ImagePlus aria-hidden="true" className="size-3.5" />
              {shown === null ? t("songMetadata.cover.add") : t("songMetadata.cover.change")}
            </span>
            {excluded && own === null && (
              <span className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {t("songMetadata.cover.noneBadge")}
              </span>
            )}
            {own === null && inherited !== null && (
              <span className="pointer-events-none absolute top-1.5 left-1.5 rounded bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                {t("songMetadata.cover.albumBadge")}
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem data-testid={`cover-picker-${level}-pick`} onSelect={onPick}>
            <ImagePlus aria-hidden="true" />
            {t("songMetadata.cover.pick")}
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={pictures.length === 0}>
              <Images aria-hidden="true" />
              {t("songMetadata.cover.fromFiles")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-72 w-56 overflow-y-auto">
              {pictures.map((file) => <SongCoverFileItem key={file.id} file={file} onChoose={onChoose} />)}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {onExclude !== undefined && own === null && albumCover !== null && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid={`cover-picker-${level}-exclude`} onSelect={() => onExclude(!excluded)}>
                {excluded ? <Undo2 aria-hidden="true" /> : <ImageOff aria-hidden="true" />}
                {excluded ? t("songMetadata.cover.useAlbum") : t("songMetadata.cover.leaveOut")}
              </DropdownMenuItem>
            </>
          )}
          {own !== null && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid={`cover-picker-${level}-clear`} onSelect={onClear}>
                {toAlbum ? <Undo2 aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                {toAlbum ? t("songMetadata.cover.useAlbum") : t("songMetadata.cover.remove")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <p className={cn("text-[11px] leading-snug text-muted-foreground", (hint === "small" || hint === "notSquare") && "text-warning")} data-testid={`cover-picker-${level}-hint`}>
        {hint === null ? emptyHint : t(`songMetadata.cover.hints.${hint}`, { width: thumbnail?.width ?? 0, height: thumbnail?.height ?? 0 })}
      </p>
    </div>
  );
}
