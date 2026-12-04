import type { ThreadAssistantMessagePart } from "@assistant-ui/react";

import { ChatTextBounder } from "@/Application/Chat/Messages/ChatTextBounder";
import { AssistantTurnRecord } from "../../Runtime/AssistantTurnRecord";

export class ProjectChatStreamTextBuffer
{
  private readonly rawText = new Map<number, string>();
  private readonly staleParts = new Set<number>();
  private step: number | null = null;

  // Providers interleave reasoning and text deltas (DeepSeek); a delta returns to its own part within the same step.
  append(parts: ThreadAssistantMessagePart[], type: "text" | "reasoning", delta: string, step: number): void
  {
    const lastIndex = parts.length - 1;
    const other = type === "text" ? "reasoning" : "text";
    const sameStep = this.step === step;
    const interleaved = sameStep && parts[lastIndex]?.type === other && parts[lastIndex - 1]?.type === type;
    const target = interleaved ? lastIndex - 1 : lastIndex;

    this.step = step;

    if (!sameStep || parts[target]?.type !== type) {
      parts.push({ type, text: "" });
      this.rawText.set(lastIndex + 1, delta);
      this.staleParts.add(lastIndex + 1);

      return;
    }

    this.rawText.set(target, `${this.rawText.get(target) ?? ""}${delta}`);
    this.staleParts.add(target);
  }

  flush(parts: ThreadAssistantMessagePart[]): void
  {
    for (const index of this.staleParts) {
      const part = parts[index];
      const raw = this.rawText.get(index) ?? "";

      if (part?.type === "text") {
        parts[index] = { ...part, text: ChatTextBounder.neutralize(AssistantTurnRecord.withoutEcho(raw)) };
      } else if (part?.type === "reasoning") {
        parts[index] = { ...part, text: ChatTextBounder.neutralize(raw) };
      }
    }

    this.staleParts.clear();
  }
}
