import type { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import type { SongCredits } from "@/Domain/Project/Types/SongCredits";
import type { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";
import type { CoverThumbnails } from "@/Views/Models/Song/Models/CoverThumbnails";

import type { SongMetadataEditing } from "../Types/SongMetadataEditing";

export interface SongMetadataContextValue
{
  readonly thumbnails: CoverThumbnails;
  readonly service: SongMetadataService;
  readonly coverDrops: CoverDropChannel;
  readonly dropping: boolean;
  readonly authorship: SongCredits;
  readonly reloadAuthorship: () => void;
  readonly editing: SongMetadataEditing;
  readonly editSong: (id: string) => void;
  readonly editAlbum: () => void;
  readonly close: () => void;
  readonly openSettings: () => void;
}
