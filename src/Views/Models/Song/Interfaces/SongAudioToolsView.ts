import type { AudioEditTool } from "../Types/AudioEditTool";
import type { AudioSnap } from "../Types/AudioSnap";

export interface SongAudioToolsView
{
  readonly tool: AudioEditTool;
  readonly onTool: (tool: AudioEditTool) => void;
  readonly snap: AudioSnap;
  readonly onSnap: (snap: AudioSnap) => void;
  readonly clip: {
    readonly muted: boolean;
    readonly canSplit: boolean;
    readonly canDuplicate: boolean;
    readonly splitReady: boolean;
  } | null;
  readonly onSplit: () => void;
  readonly onDuplicate: () => void;
  readonly onMute: () => void;
}
