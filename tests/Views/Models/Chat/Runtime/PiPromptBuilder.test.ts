import { expect, it } from "vitest";

import type { AgentTurnReplay } from "@/Application/Agents/Interfaces/AgentTurnReplay";
import { AgentConfigFactory } from "@/Application/Agents/Models/AgentConfigFactory";
import type { PiHistoryMessage } from "@/Application/Agents/Pi/Types/PiHistoryMessage";
import type { ChatAssistantMessage } from "@/Application/Chat/Interfaces/ChatAssistantMessage";
import type { ChatMessage } from "@/Application/Chat/Types/ChatMessage";
import { PiPromptBuilder } from "@/Views/Models/Chat/Runtime/PiPromptBuilder";

const CREATED = "2026-01-01T00:00:00.000Z";

function user(id: string, text: string): ChatMessage
{
  return { id, role: "user", text, attachments: [], createdAt: CREATED };
}

function assistant(id: string, text: string, changed: string | null): ChatAssistantMessage
{
  const tools = changed === null ? [] : [{
    toolCallId: `${id}-call`,
    toolName: "write_tracks",
    kind: "mutation" as const,
    status: "succeeded" as const,
    summary: changed,
    detail: null,
    revision: null,
    operationId: null,
    durationMs: 1,
    affectedIds: [],
  }];

  return {
    id,
    role: "assistant",
    text,
    reasoning: "",
    blocks: [],
    status: "complete",
    truncated: false,
    runId: null,
    documentId: "project-1",
    chatId: "chat-1",
    profileId: null,
    modelId: null,
    tools,
    error: null,
    committedOperationIds: [],
    createdAt: CREATED,
    updatedAt: CREATED,
  };
}

it("uses the same project guidance for chat and MCP, listing skills without their bodies", async () => {
  const resources = {
    instructions: "Music only",
    skills: [{ name: "compose", description: "Compose" }],
    loadSkill: () => Promise.resolve({ name: "compose", description: "Compose", body: "Use motifs", resources: [] }),
    readSkillResource: () => Promise.resolve(null),
  };

  const sections = await PiPromptBuilder.projectSections(resources);
  expect(sections.join("\n")).toContain("- compose: Compose");
  expect(sections.join("\n")).not.toContain("Use motifs");
  const prompt = await PiPromptBuilder.systemPrompt(AgentConfigFactory.create(), resources);
  expect(prompt).toContain(sections.join("\n\n"));
  expect(prompt).not.toContain("place_chat_attachment");
});

it("tells the chat assistant only of the ways of asking the project has on, and never MCP clients", async () => {
  const resources = (questions: boolean, soundChoices: boolean) => ({
    instructions: "",
    skills: [],
    loadSkill: () => Promise.resolve(null),
    readSkillResource: () => Promise.resolve(null),
    interactions: { questions, soundChoices },
  });

  const both = await PiPromptBuilder.systemPrompt(AgentConfigFactory.create(), resources(true, true));
  const questions = await PiPromptBuilder.systemPrompt(AgentConfigFactory.create(), resources(true, false));
  const none = await PiPromptBuilder.systemPrompt(AgentConfigFactory.create(), resources(false, false));

  expect(both).toContain("ask_question:");
  expect(both).toContain("offer_sounds:");
  expect(questions).toContain("ask_question:");
  expect(questions).not.toContain("offer_sounds");
  expect(none).not.toContain("ask_question");
  expect(none).not.toContain("# Asking the user");
  expect((await PiPromptBuilder.projectSections(resources(true, true))).join("\n")).not.toContain("ask_question");
});

function textOf(entry: PiHistoryMessage | undefined): string | undefined
{
  return entry?.role === "user" || entry?.role === "assistant" ? entry.text : undefined;
}

it("replays a turn's record with the next user message, never in the assistant's text", () => {
  const thread = [
    user("u1", "Write a verse"),
    assistant("a1", "Verse written.\n<turn-record> - Changed: write_tracks </turn-record>", "Added lead"),
    user("u2", "Brighter"),
    assistant("a2", "", "Mix brighter"),
  ];

  const history = PiPromptBuilder.history(thread);

  expect(history.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant"]);
  expect(textOf(history[1])).toBe("Verse written.");
  expect(textOf(history[2])).toMatch(/^<turn-record>\n[^]*- Changed: Added lead\n<\/turn-record>\n\nBrighter$/u);
  expect(textOf(history[3])).toBe("(No reply text; the turn only used tools.)");
  expect(PiPromptBuilder.prompt(thread, "Now the chorus")).toMatch(/^<turn-record>\n[^]*- Changed: Mix brighter\n<\/turn-record>\n\nNow the chorus$/u);
  expect(PiPromptBuilder.prompt(thread.slice(0, 3), "Now the chorus")).toBe("Now the chorus");
});

it("replays a turn kept whole as the model saw it, with no record before the next message", () => {
  const replay = {
    messages: [
      { role: "user", content: [{ type: "text", text: "<turn-context>…</turn-context>\n\nWrite a verse" }], timestamp: 1 },
      { role: "assistant", content: [{ type: "toolCall", id: "c1", name: "get_song", arguments: {} }], stopReason: "toolUse", timestamp: 2 },
      { role: "toolResult", toolCallId: "c1", toolName: "get_song", content: [{ type: "text", text: "song…" }], isError: false, timestamp: 3 },
      { role: "assistant", content: [{ type: "text", text: "Verse written." }], stopReason: "stop", timestamp: 4 },
    ],
  };

  const thread: ChatMessage[] = [user("u1", "Write a verse"), { ...assistant("a1", "Verse written.", "Added lead"), replay }];

  expect(PiPromptBuilder.history(thread, new Set(["a1"]))).toEqual([{ role: "turn", replay }]);
  expect(PiPromptBuilder.prompt(thread, "Now the chorus", new Set(["a1"]))).toBe("Now the chorus");
  expect(PiPromptBuilder.history(thread).map((entry) => entry.role)).toEqual(["user", "assistant"]);
});

function turn(id: string, messages: Record<string, unknown>[], extra: Partial<AgentTurnReplay> = {}): ChatAssistantMessage
{
  return { ...assistant(id, "Done.", null), replay: { messages, ...extra } };
}

const ASK = { role: "user", content: [{ type: "text", text: "Go on" }], timestamp: 1 };
const REASONED = { role: "assistant", content: [{ type: "thinking", thinking: "", thinkingSignature: "sig" }, { type: "text", text: "Done." }], stopReason: "stop", timestamp: 2 };
const SKILLS_ON = { role: "system", content: "", sections: { skills: "# Skills\n- compose" }, timestamp: 0 };

it("hands the planner the opening message a turn kept and every system update since, and sends a worded turn's update before it", () => {
  const leading = { role: "system", content: "", sections: { "nodaw-instructions": "Be brief" }, timestamp: 0 };
  const thread: ChatMessage[] = [user("u1", "Start"), turn("a1", [ASK, REASONED], { leading }), user("u2", "More"), turn("a2", [SKILLS_ON, ASK, REASONED])];

  expect(PiPromptBuilder.conversationSystem(thread)).toEqual({ leading, updates: [SKILLS_ON] });
  expect(PiPromptBuilder.history(thread, new Set(["a1"])).map((entry) => entry.role)).toEqual(["turn", "system", "user", "assistant"]);
});

it("leaves out the reasoning of kept turns signed while fewer earlier turns went as words, from the oldest end", () => {
  const thread: ChatMessage[] = [
    user("u1", "One"),
    turn("a1", [ASK, REASONED], { droppedTurns: 0 }),
    user("u2", "Two"),
    turn("a2", [ASK, REASONED], { droppedTurns: 0 }),
    user("u3", "Three"),
    turn("a3", [ASK, REASONED], { droppedTurns: 1 }),
  ];

  const history = PiPromptBuilder.history(thread, new Set(["a2", "a3"]));
  const reasoning = history.map((entry) => entry.role === "turn" ? JSON.stringify(entry.replay.messages).includes("thinking") : null);

  expect(reasoning).toEqual([null, null, false, true]);
});
