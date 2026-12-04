import type { PreparedTakeClip } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import type { TakeClipTake } from "./TakeClipTake";

export interface TakeClipSources
{
  take(fileId: string): TakeClipTake | null;
  prepared(key: string): PreparedTakeClip | undefined;
  failure(key: string): string | undefined;
}
