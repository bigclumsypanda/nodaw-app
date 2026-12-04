import type { SongPartClickMode } from "@/Views/Models/Song/Types/SongPartClickMode";
import type { SongPartRef } from "@/Views/Models/Song/Types/SongSelection";

export interface SongPartSelection
{
  readonly selectPart: (ref: SongPartRef, mode: SongPartClickMode) => void;
  readonly clearSelection: () => void;
  readonly toggleLoop: () => void;
  readonly stopLoop: () => void;
  readonly jumpPart: (direction: -1 | 1) => void;
}
