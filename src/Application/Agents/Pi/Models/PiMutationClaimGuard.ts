import type { AgentMessage, AgentTurnContext } from "@earendil-works/pi-agent-core";
import type { ToolResultMessage } from "@earendil-works/pi-ai";

import type { NoDawToolKind } from "../../Types/NoDawToolKind";
import { PI_MUTATION_CLAIM_FOLLOW_UP } from "../Config/PiAgentPrompts";
import { PI_COMPLETION_CLAIM_PATTERN } from "../Config/PiMutationClaimPatterns";

export class PiMutationClaimGuard
{
  private readonly toolKinds: ReadonlyMap<string, NoDawToolKind>;
  private successfulMutations = 0;
  private nudged = false;

  constructor(toolKinds: ReadonlyMap<string, NoDawToolKind>)
  {
    this.toolKinds = toolKinds;
  }

  static hasCompletionClaim(text: string): boolean
  {
    return PI_COMPLETION_CLAIM_PATTERN.test(text);
  }

  takeFollowUp(now: () => number, turn: AgentTurnContext): AgentMessage[]
  {
    this.recordMutations(turn.toolResults);

    if (
      this.nudged
      || this.successfulMutations > 0
      || PiMutationClaimGuard.hasToolCalls(turn)
      || !PiMutationClaimGuard.claimsCompletion(turn.message)
    ) {
      return [];
    }

    this.nudged = true;

    return [{
      role: "user",
      content: [{ type: "text", text: PI_MUTATION_CLAIM_FOLLOW_UP }],
      timestamp: now(),
    }];
  }

  private recordMutations(results: readonly ToolResultMessage[]): void
  {
    for (const result of results) {
      if (result.isError) {
        continue;
      }

      const kind = this.toolKinds.get(result.toolName);

      if (kind === undefined || kind === "mutation") {
        this.successfulMutations += 1;
      }
    }
  }

  private static claimsCompletion(message: AgentMessage): boolean
  {
    if (message.role !== "assistant") {
      return false;
    }

    const text = message.content
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n");

    return text !== "" && PiMutationClaimGuard.hasCompletionClaim(text);
  }

  private static hasToolCalls(turn: AgentTurnContext): boolean
  {
    return turn.message.content.some((part) => part.type === "toolCall");
  }
}
