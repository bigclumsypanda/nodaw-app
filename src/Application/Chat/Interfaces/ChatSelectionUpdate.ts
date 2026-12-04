import type { ReasoningEffort } from "../Types/ReasoningEffort";

// Model and reasoning share one session row: separate read-modify-write updates could clobber each other.
export interface ChatSelectionUpdate
{
  readonly profileId: string | null;
  readonly modelId: string | null;
  readonly reasoningEffort: ReasoningEffort | null;
}
