import type { ClipSelection } from "./ClipSelection";
import type { SongAudioClip } from "./SongAudioClip";
import type { SongAudioPiece } from "./SongAudioPiece";
import type { SongBoardNote } from "./SongBoardNote";
import type { SongClipKind } from "./SongClipKind";

export interface SongBoardCell
{
  readonly kind: SongClipKind;
  readonly override: boolean;
  readonly frozen: boolean;
  readonly notes: readonly SongBoardNote[];
  readonly audio: SongAudioClip | null;
  readonly piece: SongAudioPiece | null;
  readonly selection: ClipSelection;
}
