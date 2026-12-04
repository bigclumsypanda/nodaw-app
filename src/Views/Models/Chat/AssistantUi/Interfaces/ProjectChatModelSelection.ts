import type { ReasoningEffort } from "@/Application/Chat/Types/ReasoningEffort";

export interface ProjectChatModelSelection
{
  readonly profileId: string;
  readonly modelId: string;
  readonly reasoningEffort: ReasoningEffort | null;
}
