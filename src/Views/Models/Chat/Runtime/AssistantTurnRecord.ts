import type { ChatAssistantMessage } from "@/Application/Chat/Interfaces/ChatAssistantMessage";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import { ASSISTANT_TURN_RECORD } from "../Config/AssistantTurnRecordConfig";

// Derived only from the persisted transcript, so it is byte-identical on later turns and keeps the prompt-cache prefix stable.
export class AssistantTurnRecord
{
  static describe(message: ChatAssistantMessage): string | null
  {
    const lines = [...AssistantTurnRecord.toolLines(message.tools), ...AssistantTurnRecord.endingLines(message)];

    if (lines.length === 0) {
      return null;
    }

    return [ASSISTANT_TURN_RECORD.open, ASSISTANT_TURN_RECORD.heading, ...lines.map((line) => `- ${line}`), ASSISTANT_TURN_RECORD.close].join("\n");
  }

  static withoutEcho(text: string): string
  {
    const open = ASSISTANT_TURN_RECORD.open;
    let result = text;

    for (let start = result.indexOf(open); start !== -1;) {
      const close = result.indexOf(ASSISTANT_TURN_RECORD.close, start);
      const end = close === -1 ? result.length : close + ASSISTANT_TURN_RECORD.close.length;
      const before = result.slice(0, start).trimEnd();

      result = `${before}${result.slice(end)}`;
      start = result.indexOf(open, before.length);
    }

    return result;
  }

  private static toolLines(tools: readonly ChatToolActivity[]): string[]
  {
    const lines: string[] = [];

    const changes = tools
      .filter((tool) => tool.kind === "mutation" && tool.status === "succeeded")
      .map((tool) => AssistantTurnRecord.clip(tool.summary ?? tool.toolName, ASSISTANT_TURN_RECORD.maxSummaryChars));

    const reads = AssistantTurnRecord.countByName(tools.filter((tool) => tool.kind === "read" && tool.status === "succeeded"));
    const failures = AssistantTurnRecord.countByName(tools.filter((tool) => tool.status === "failed" || tool.status === "conflict"));

    for (const change of changes.slice(0, ASSISTANT_TURN_RECORD.maxChanges)) {
      lines.push(`${ASSISTANT_TURN_RECORD.changed}: ${change}`);
    }

    if (changes.length > ASSISTANT_TURN_RECORD.maxChanges) {
      lines.push(`${ASSISTANT_TURN_RECORD.changed}: +${changes.length - ASSISTANT_TURN_RECORD.maxChanges} more`);
    }

    if (reads.length > 0) {
      lines.push(`${ASSISTANT_TURN_RECORD.read}: ${reads}`);
    }

    if (failures.length > 0) {
      lines.push(`${ASSISTANT_TURN_RECORD.failed}: ${failures}`);
    }

    return lines;
  }

  private static endingLines(message: ChatAssistantMessage): string[]
  {
    const lines: string[] = [];

    switch (message.status) {
      case "cancelled":
        lines.push(ASSISTANT_TURN_RECORD.cancelled);
        break;

      case "interrupted":
      case "streaming":
        lines.push(ASSISTANT_TURN_RECORD.interrupted);
        break;

      case "error":
        lines.push(AssistantTurnRecord.errorLine(message));
        break;

      case "complete":
        break;
    }

    if (message.truncated) {
      lines.push(ASSISTANT_TURN_RECORD.truncated);
    }

    return lines;
  }

  private static errorLine(message: ChatAssistantMessage): string
  {
    const detail = message.error?.message.trim() ?? "";

    if (detail.length === 0) {
      return `${ASSISTANT_TURN_RECORD.error}.`;
    }

    return `${ASSISTANT_TURN_RECORD.error}: ${AssistantTurnRecord.clip(detail, ASSISTANT_TURN_RECORD.maxErrorChars)}`;
  }

  private static countByName(tools: readonly ChatToolActivity[]): string
  {
    const counts = new Map<string, number>();

    for (const tool of tools) {
      counts.set(tool.toolName, (counts.get(tool.toolName) ?? 0) + 1);
    }

    return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(", ");
  }

  private static clip(text: string, limit: number): string
  {
    const singleLine = text.replace(/\s+/g, " ").trim();

    return singleLine.length > limit ? `${singleLine.slice(0, limit - 1)}…` : singleLine;
  }
}
