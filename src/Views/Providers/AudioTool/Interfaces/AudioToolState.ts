import type { AudioEditTool } from "@/Views/Models/Song/Types/AudioEditTool";
import type { AudioSnap } from "@/Views/Models/Song/Types/AudioSnap";

export interface AudioToolState
{
  readonly tool: AudioEditTool;
  readonly snap: AudioSnap;
  readonly track: string | null;
}
