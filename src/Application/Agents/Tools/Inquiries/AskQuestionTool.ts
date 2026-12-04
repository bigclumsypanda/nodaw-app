import { AGENT_INQUIRY_LIMITS } from "../../Config/AgentInquiryConfig";
import type { AgentQuestionInquiry } from "../../Interfaces/AgentQuestionInquiry";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { AgentInquiries } from "../../Models/AgentInquiries";
import type { AgentInquiryAnswer } from "../../Types/AgentInquiryAnswer";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";
import { AgentInquiryInput } from "./AgentInquiryInput";

export class AskQuestionTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "ask_question",
    description:
      "Ask the user one question and wait for the answer: up to 3 short answers, one of them recommended; the user may answer in their own words instead. Use it when a choice is the user's (direction, style, scope) and the request does not settle it — not for what you can decide or check yourself.",
    inputSchema: AgentToolValidation.objectSchema({
      question: { type: "string", description: "One short question." },
      options: {
        type: "array",
        minItems: 1,
        maxItems: AGENT_INQUIRY_LIMITS.options,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["label"],
          properties: {
            label: { type: "string", description: "A short answer, a few words (e.g. `Yes`, `Dark and slow`)." },
            description: { type: "string", description: "Optional: what choosing it means, one sentence." },
          },
        },
      },
      recommended: { type: "integer", minimum: 1, maximum: AGENT_INQUIRY_LIMITS.options, description: "The number (1-based) of the answer you recommend; the user sees it marked." },
    }, ["question", "options", "recommended"]),
    validateFields: (input) => {
      const checked = AgentInquiryInput.question(input);

      return checked.ok ? null : checked.error;
    },
  });

  static bind(inquiries: AgentInquiries): NoDawBoundTool
  {
    return {
      ...AskQuestionTool.definition,
      handle: async (input, context) => {
        const checked = AgentInquiryInput.question(input);

        if (!checked.ok) {
          return { ok: false, error: checked.error };
        }

        if (!context.isCurrent()) {
          return { ok: false, error: "agent context changed; result discarded" };
        }

        const answer = await inquiries.ask(checked.value, context.signal);

        return AskQuestionTool.outcome({ ...checked.value, id: "" }, answer);
      },
    };
  }

  private static outcome(question: AgentQuestionInquiry, answer: AgentInquiryAnswer): NoDawToolOutcome
  {
    if (answer.kind === "text") {
      return { ok: true, summary: "The user answered in their own words", data: { answer: answer.text, ownWords: true } };
    }

    if (answer.kind === "delegate") {
      return { ok: true, summary: "The user left it to you", data: { delegated: true, note: "Go with the answer you recommended." } };
    }

    const option = answer.kind === "option" ? question.options[answer.index] : undefined;

    if (option === undefined || answer.kind !== "option") {
      return { ok: false, error: "the user's answer did not match an option" };
    }

    return { ok: true, summary: `The user chose “${option.label}”`, data: { answer: option.label, option: answer.index + 1 } };
  }
}
