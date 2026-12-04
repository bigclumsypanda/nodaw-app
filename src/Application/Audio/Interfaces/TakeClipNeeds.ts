import type { TakeClipRequest } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

export interface TakeClipNeeds
{
  readonly clips: Map<string, TakeClipRequest>;
  readonly clean: { sha256: string; start: number; end: number }[];
  readonly analyses: Set<string>;
}
