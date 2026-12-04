import type { SystemMessage } from "@earendil-works/pi-ai";

import { AGENT_INQUIRY_HEADING, ASK_QUESTION_GUIDANCE, OFFER_SOUNDS_GUIDANCE } from "@/Application/Agents/Config/AgentInquiryInstructions";
import type { AgentProjectResources } from "@/Application/Agents/Interfaces/AgentProjectResources";
import type { AgentTurnReplay } from "@/Application/Agents/Interfaces/AgentTurnReplay";
import type { ProjectAgentConfig } from "@/Application/Agents/Interfaces/ProjectAgentConfig";
import type { PiConversationSystemInput } from "@/Application/Agents/Pi/Interfaces/PiConversationSystemInput";
import { PiReplayThinking } from "@/Application/Agents/Pi/Models/PiReplayThinking";
import type { PiHistoryMessage } from "@/Application/Agents/Pi/Types/PiHistoryMessage";
import type { ChatMessage } from "@/Application/Chat/Types/ChatMessage";
import { ASSISTANT_TURN_RECORD } from "../Config/AssistantTurnRecordConfig";
import { PI_SYSTEM_SECTIONS } from "../Config/PiSystemSectionsConfig";
import { AssistantTurnRecord } from "./AssistantTurnRecord";
import { ChatAttachmentPromptNotes } from "./ChatAttachmentPromptNotes";
import { PiTurnReplaySelection } from "./PiTurnReplaySelection";

export class PiPromptBuilder
{
  static async systemPrompt(config: ProjectAgentConfig, resources: AgentProjectResources | null): Promise<string>
  {
    return Object.values(await PiPromptBuilder.systemSections(config, resources)).join("\n\n");
  }

  static async systemSections(config: ProjectAgentConfig, resources: AgentProjectResources | null): Promise<Record<string, string>>
  {
    const inquiries = PiPromptBuilder.inquirySection(resources);

    return {
      [PI_SYSTEM_SECTIONS.instructions]: config.instructions,
      ...await PiPromptBuilder.namedProjectSections(resources),
      ...(inquiries === null ? {} : { [PI_SYSTEM_SECTIONS.inquiry]: inquiries }),
    };
  }

  private static inquirySection(resources: AgentProjectResources | null): string | null
  {
    const interactions = resources?.interactions;

    if (interactions === undefined) {
      return null;
    }

    const lines = [...(interactions.questions ? [ASK_QUESTION_GUIDANCE] : []), ...(interactions.soundChoices ? [OFFER_SOUNDS_GUIDANCE] : [])];

    return lines.length === 0 ? null : [AGENT_INQUIRY_HEADING, ...lines].join("\n");
  }

  static async projectSections(resources: AgentProjectResources | null): Promise<string[]>
  {
    return Object.values(await PiPromptBuilder.namedProjectSections(resources));
  }

  private static namedProjectSections(resources: AgentProjectResources | null): Promise<Record<string, string>>
  {
    const sections: Record<string, string> = {};
    const instructions = resources?.instructions.trim() ?? "";

    if (instructions.length > 0) {
      sections[PI_SYSTEM_SECTIONS.project] = `# Project instructions\n${instructions}`;
    }

    const skills = resources?.skills ?? [];

    if (skills.length > 0) {
      const catalog = skills.map((skill) => `- ${skill.name}: ${skill.description}`).join("\n");

      sections[PI_SYSTEM_SECTIONS.skills] = `# Skills\nCall load_skill to read one when it is relevant:\n${catalog}`;
    }

    return Promise.resolve(sections);
  }

  static conversationSystem(messages: readonly ChatMessage[]): PiConversationSystemInput["stored"]
  {
    let leading: SystemMessage | null = null;
    const updates: SystemMessage[] = [];

    for (const message of messages) {
      const replay = message.role === "assistant" ? message.replay : null;

      if (replay === null || replay === undefined) {
        continue;
      }

      leading ??= (replay.leading as SystemMessage | undefined) ?? null;

      if (leading !== null) {
        updates.push(...PiPromptBuilder.systemUpdates(replay) as unknown as SystemMessage[]);
      }
    }

    return { leading, updates };
  }

  static history(messages: readonly ChatMessage[], replayed: ReadonlySet<string> = new Set()): readonly PiHistoryMessage[]
  {
    const history: PiHistoryMessage[] = [];
    const stale = PiPromptBuilder.staleReasoning(messages, replayed);
    let record: string | null = null;

    for (const [index, message] of messages.entries()) {
      const next = messages[index + 1];
      const nextReplay = next?.role === "assistant" ? next.replay ?? null : null;

      if (message.role === "user" && next !== undefined && nextReplay !== null && replayed.has(next.id)) {
        history.push({ role: "turn", replay: stale.has(next.id) ? PiReplayThinking.without(nextReplay) : nextReplay });
        record = null;

        continue;
      }

      if (message.role === "user") {
        history.push(...PiPromptBuilder.systemUpdates(nextReplay).map((update) => ({ role: "system" as const, message: update })));
        history.push({ role: "user", text: PiPromptBuilder.withRecord(record, ChatAttachmentPromptNotes.compose(message.text, message.attachments)) });
        record = null;

        continue;
      }

      if (replayed.has(message.id)) {
        continue;
      }

      record = AssistantTurnRecord.describe(message);
      history.push({ role: "assistant", text: AssistantTurnRecord.withoutEcho(message.text).trim() || (record === null ? "" : ASSISTANT_TURN_RECORD.silent) });
    }

    return history.filter((entry) => (entry.role !== "user" && entry.role !== "assistant") || entry.text.length > 0);
  }

  static prompt(messages: readonly ChatMessage[], prompt: string, replayed: ReadonlySet<string> = new Set()): string
  {
    const last = messages.at(-1);
    const record = last?.role === "assistant" && !replayed.has(last.id) ? AssistantTurnRecord.describe(last) : null;

    return PiPromptBuilder.withRecord(record, prompt);
  }

  private static staleReasoning(messages: readonly ChatMessage[], replayed: ReadonlySet<string>): ReadonlySet<string>
  {
    const dropped = PiTurnReplaySelection.dropped(messages, replayed);
    const kept: string[] = [];
    let staleUpTo = -1;

    for (const message of messages) {
      if (message.role !== "assistant" || message.replay === null || message.replay === undefined || !replayed.has(message.id)) {
        continue;
      }

      kept.push(message.id);

      if (!PiReplayThinking.holds(message.replay, dropped)) {
        staleUpTo = kept.length - 1;
      }
    }

    return new Set(kept.slice(0, staleUpTo + 1));
  }

  private static systemUpdates(replay: AgentTurnReplay | null): readonly Readonly<Record<string, unknown>>[]
  {
    return replay?.messages.filter((message) => message["role"] === "system") ?? [];
  }

  private static withRecord(record: string | null, text: string): string
  {
    return record === null ? text : `${record}\n\n${text}`;
  }
}
