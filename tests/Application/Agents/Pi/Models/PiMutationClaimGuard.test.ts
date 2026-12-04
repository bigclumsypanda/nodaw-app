import type { AgentTurnContext } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, ToolResultMessage } from "@earendil-works/pi-ai";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/providers/faux";
import { describe, expect, it } from "vitest";

import { PI_MUTATION_CLAIM_FOLLOW_UP } from "@/Application/Agents/Pi/Config/PiAgentPrompts";
import { PiMutationClaimGuard } from "@/Application/Agents/Pi/Models/PiMutationClaimGuard";
import type { NoDawToolKind } from "@/Application/Agents/Types/NoDawToolKind";

const TOOL_KINDS: ReadonlyMap<string, NoDawToolKind> = new Map([
  ["get_song", "read"],
  ["write_tracks", "mutation"],
]);

const NUDGE = PI_MUTATION_CLAIM_FOLLOW_UP;

function toolResult(toolName: string, isError = false): ToolResultMessage
{
  return {
    role: "toolResult",
    toolCallId: `call-${toolName}`,
    toolName,
    content: [{ type: "text", text: `${toolName} result` }],
    isError,
    timestamp: 0,
  };
}

function turn(message: AssistantMessage, results: readonly ToolResultMessage[] = []): AgentTurnContext
{
  return { message, toolResults: [...results], context: { messages: [] }, newMessages: [] };
}

function followUpTexts(guard: PiMutationClaimGuard, current: AgentTurnContext): string[]
{
  return guard.takeFollowUp(() => 1_000, current).flatMap((message) => {
    if (message.role !== "user" || typeof message.content === "string") {
      return [];
    }

    return message.content.filter((part) => part.type === "text").map((part) => part.text);
  });
}

describe("PiMutationClaimGuard", () => {
  it("nudges a completion claim that never happened", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("I added a pad and moved the lead up an octave.")))).toEqual([NUDGE]);
  });

  it("nudges passive and bare completion claims", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("Done — the mix has been updated.")))).toEqual([NUDGE]);
  });

  it("stays silent for question and advice answers", () => {
    for (
      const answer of [
        "Try a gentle low-pass around 2 kHz; I would not change anything else.",
        "The mud comes from the 200–400 Hz buildup; set the cutoff to about 180 Hz.",
        "The chorus is mostly fine; I would tighten the low end and add a little space.",
        "Yes, it is ready to render once you check the true peak.",
        "A riser is a swept noise or saw layer with a filter envelope.",
      ]
    ) {
      const guard = new PiMutationClaimGuard(TOOL_KINDS);

      expect(followUpTexts(guard, turn(fauxAssistantMessage(answer))), answer).toEqual([]);
    }
  });

  it("stays silent for non-English claims (documented limitation)", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("Ich habe den Bass lauter gemacht.")))).toEqual([]);
  });

  it("stays silent when a mutation succeeded, including later turns", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("I added the drums."), [toolResult("write_tracks")]))).toEqual([]);
    expect(followUpTexts(guard, turn(fauxAssistantMessage("I also fixed the mix.")))).toEqual([]);
  });

  it("nudges after a read-only success when the reply claims a change", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("I added the drums."), [toolResult("get_song")]))).toEqual([NUDGE]);
  });

  it("nudges when the mutation failed but the reply claims success", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("I added the drums."), [toolResult("write_tracks", true)]))).toEqual([NUDGE]);
  });

  it("matches claims as whole words and ignores plans or offers", () => {
    expect(PiMutationClaimGuard.hasCompletionClaim("I added a pad.")).toBe(true);
    expect(PiMutationClaimGuard.hasCompletionClaim("I have just updated the mix.")).toBe(true);
    expect(PiMutationClaimGuard.hasCompletionClaim("The pad has been created.")).toBe(true);
    expect(PiMutationClaimGuard.hasCompletionClaim("Done.")).toBe(true);
    expect(PiMutationClaimGuard.hasCompletionClaim("I will add a pad.")).toBe(false);
    expect(PiMutationClaimGuard.hasCompletionClaim("I can set the cutoff for you.")).toBe(false);
    expect(PiMutationClaimGuard.hasCompletionClaim("Should I add a pad?")).toBe(false);
    expect(PiMutationClaimGuard.hasCompletionClaim("Open the settings and lower the lead.")).toBe(false);
  });

  it("nudges only once per run", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("I added a pad.")))).toHaveLength(1);
    expect(followUpTexts(guard, turn(fauxAssistantMessage("I changed the bass too.")))).toEqual([]);
  });

  it("waits while the turn still has tool calls", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);
    const reading = turn(fauxAssistantMessage(fauxToolCall("get_song", {})), [toolResult("get_song")]);

    expect(followUpTexts(guard, reading)).toEqual([]);
    expect(followUpTexts(guard, turn(fauxAssistantMessage("I added a pad.")))).toEqual([NUDGE]);
  });

  it("treats an unclassified tool success as a mutation", () => {
    const guard = new PiMutationClaimGuard(TOOL_KINDS);

    expect(followUpTexts(guard, turn(fauxAssistantMessage("I updated the song."), [toolResult("mcp_edit_song")]))).toEqual([]);
  });
});
