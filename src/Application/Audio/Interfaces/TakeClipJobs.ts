import type { TakeClipRequest } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

export interface TakeClipJobs
{
  readonly clips: readonly { readonly key: string; readonly request: TakeClipRequest }[];
  readonly clean: readonly { readonly sha256: string; readonly start: number; readonly end: number }[];
  readonly analyses: readonly string[];
}
