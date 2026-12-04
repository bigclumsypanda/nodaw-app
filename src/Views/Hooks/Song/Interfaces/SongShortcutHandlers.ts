import type { AudioToolCommand } from "@/Views/Models/Song/Types/AudioToolCommand";

export interface SongShortcutHandlers
{
  readonly onTogglePlay: () => void;
  readonly onToggleLoop: () => void;
  readonly onJump: (direction: -1 | 1) => void;
  readonly onToggleMute: () => void;
  readonly onToggleSolo: () => void;
  readonly onClearSelection: () => void;
  readonly onDeleteClip: () => void;
  readonly onAudio?: (command: AudioToolCommand) => boolean;
}
