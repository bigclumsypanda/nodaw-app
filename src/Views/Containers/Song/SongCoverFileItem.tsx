import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { CoverArt } from "@/Views/Components/Projects/CoverArt";
import { DropdownMenuItem } from "@/Views/Components/Ui/dropdown-menu";
import { useCoverUrl } from "@/Views/Hooks/Song/useCoverUrl";

interface SongCoverFileItemProps
{
  readonly file: WorkspaceFile;
  readonly onChoose: (file: WorkspaceFile) => void;
}

export function SongCoverFileItem({ file, onChoose }: SongCoverFileItemProps)
{
  const thumbnail = useCoverUrl(file.sha256, 64);

  return (
    <DropdownMenuItem data-testid={`cover-file-${file.id}`} onSelect={() => onChoose(file)}>
      <CoverArt alt="" className="w-7 rounded" url={thumbnail?.url ?? null} />
      <span className="truncate">{file.name}</span>
    </DropdownMenuItem>
  );
}
