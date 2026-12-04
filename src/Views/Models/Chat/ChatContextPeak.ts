import { getThreadMessageTokenUsage, type ThreadTokenUsage, type TokenUsageExtractableMessage } from "@assistant-ui/ai-sdk";

export class ChatContextPeak
{
  static of(messages: readonly TokenUsageExtractableMessage[]): ThreadTokenUsage | undefined
  {
    let peak: ThreadTokenUsage | undefined;

    for (const message of messages) {
      const usage = getThreadMessageTokenUsage(message);

      if (usage !== undefined && (usage.totalTokens ?? 0) > (peak?.totalTokens ?? 0)) {
        peak = usage;
      }
    }

    return peak;
  }
}
