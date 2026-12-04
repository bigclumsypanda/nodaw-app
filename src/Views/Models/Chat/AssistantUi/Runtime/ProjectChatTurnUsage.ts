import type { ChatTokenUsage } from "@/Application/Chat/Interfaces/ChatTokenUsage";

export class ProjectChatTurnUsage
{
  private reading: ChatTokenUsage | null = null;

  get value(): ChatTokenUsage | null
  {
    return this.reading;
  }

  record(inputTokens: number | undefined, outputTokens: number | undefined): void
  {
    if (inputTokens === undefined || outputTokens === undefined || !Number.isFinite(inputTokens) || !Number.isFinite(outputTokens)) {
      return;
    }

    const input = Math.max(0, Math.floor(inputTokens));
    const output = Math.max(0, Math.floor(outputTokens));

    if (input + output > (this.reading?.totalTokens ?? 0)) {
      this.reading = { inputTokens: input, outputTokens: output, totalTokens: input + output };
    }
  }
}
