import type { ModelContext } from "@assistant-ui/react";

import { NO_DAW_REASONING_EFFORTS } from "@/Application/Agents/Config/ReasoningEfforts";
import type { ReasoningEffort } from "@/Application/Chat/Types/ReasoningEffort";
import { PROJECT_CHAT_MODEL_ID_SEPARATOR } from "../Config/ProjectChatModelConfig";
import type { ProjectChatModelSelection } from "../Interfaces/ProjectChatModelSelection";

export class ProjectChatModelSelectionReader
{
  static fromContext(context: ModelContext): ProjectChatModelSelection | null
  {
    const name = context.config?.modelName;

    if (typeof name !== "string") {
      return null;
    }

    const separator = name.indexOf(PROJECT_CHAT_MODEL_ID_SEPARATOR);

    if (separator <= 0 || separator === name.length - 1) {
      return null;
    }

    return {
      profileId: name.slice(0, separator),
      modelId: name.slice(separator + 1),
      reasoningEffort: ProjectChatModelSelectionReader.reasoningEffort(context.config?.reasoningEffort),
    };
  }

  private static reasoningEffort(value: string | undefined): ReasoningEffort | null
  {
    if (value === undefined) {
      return null;
    }

    return NO_DAW_REASONING_EFFORTS.find((effort) => effort === value) ?? null;
  }
}
