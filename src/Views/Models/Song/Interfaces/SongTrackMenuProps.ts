import type { SongBoardRow } from "../Types/SongBoardRow";

export interface SongTrackMenuProps
{
  readonly row: SongBoardRow;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly canAddLayer: boolean;
  readonly onChangeSound: () => void;
  readonly onMove: (direction: -1 | 1) => void;
  readonly onAddLayer: (track: string) => void;
  readonly onRemoveLayer: (name: string) => void;
  readonly onClearClips: (track: string) => void;
  readonly onRemoveTrack: (track: string) => void;
  readonly onDuplicateTrack: (track: string) => void;
  readonly onExportTrack?: (track: string) => void;
  readonly onAutomate: (track: string, target: string) => void;
  readonly automated: readonly string[];
  readonly effectTargets: readonly string[];
  readonly targetNames?: ReadonlyMap<string, string>;
}
