import type { TakeClipJobs } from "./TakeClipJobs";
import type { TakeClipSources } from "./TakeClipSources";

export interface TakeClipPreparer extends TakeClipSources
{
  // Renders pass `waitForClean` so a rendered file never mixes the two vocal separations.
  prepare(jobs: TakeClipJobs, options?: { readonly waitForClean?: boolean; readonly signal?: AbortSignal }): Promise<boolean>;
  subscribe(listener: () => void): () => void;
}
