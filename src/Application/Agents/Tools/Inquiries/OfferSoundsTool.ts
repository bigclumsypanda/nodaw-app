import { AGENT_INQUIRY_LIMITS, SOUND_CANDIDATE_DEFAULT_CHORDS } from "../../Config/AgentInquiryConfig";
import type { AgentSoundCandidate } from "../../Interfaces/AgentSoundCandidate";
import type { AgentSoundGroup } from "../../Interfaces/AgentSoundGroup";
import type { AgentSoundPick } from "../../Interfaces/AgentSoundPick";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { SoundOfferRequest } from "../../Interfaces/SoundOfferRequest";
import type { AgentInquiries } from "../../Models/AgentInquiries";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { SoundCandidateBuilder } from "../../Models/SoundCandidateBuilder";
import { SoundCandidatePlans } from "../../Models/SoundCandidatePlans";
import type { AgentInquiryAnswer } from "../../Types/AgentInquiryAnswer";
import type { AgentInquiryChecked } from "../../Types/AgentInquiryChecked";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";
import { AgentInquiryInput } from "./AgentInquiryInput";

export class OfferSoundsTool
{
  private static readonly CLIP_SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["kind"],
    properties: {
      kind: { type: "string", enum: [...AgentInquiryInput.CLIP_KINDS] },
      pattern: { type: "string", description: "Pattern text as write_tracks takes it (see the DSL reference)." },
      params: { type: "object", description: "Clip parameters as write_tracks takes them." },
    },
  } as const;

  static readonly definition = AgentToolValidation.defineReadTool({
    name: "offer_sounds",
    description:
      "Let the user choose by ear instead of picking yourself or listing options as text — whenever the user asks to replace a part's sound without naming the new one, asks to choose, is unsure, or a central part's sound is open: per part up to 3 sounds from find_sounds, all playing the same short phrase you write in the song's tempo and key; the user listens and picks one per part, answers in words, or leaves the choice to you.",
    inputSchema: AgentToolValidation.objectSchema({
      title: { type: "string", description: "Optional: one short line above the choices, e.g. `Sounds for the verse`." },
      chords: {
        type: "string",
        description: "Optional: chords under the phrases as the score writes them, one bar per `|` (at most 4), e.g. `i | VI`; default `I | IV`. A phrase lasts at least as many bars as the chords.",
      },
      parts: {
        type: "array",
        minItems: 1,
        maxItems: AGENT_INQUIRY_LIMITS.parts,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["part", "role", "clip", "candidates"],
          properties: {
            part: { type: "string", description: "What the part is, e.g. `Guitar`, `Drums`." },
            role: { type: "string", enum: [...AgentInquiryInput.ROLES] },
            bars: { type: "integer", minimum: 1, maximum: AGENT_INQUIRY_LIMITS.bars.max, description: `Bars of the phrase; default ${AGENT_INQUIRY_LIMITS.bars.default}.` },
            clip: { ...OfferSoundsTool.CLIP_SCHEMA, description: "The phrase every candidate of this part plays, written like a write_tracks clip." },
            candidates: {
              type: "array",
              minItems: 1,
              maxItems: AGENT_INQUIRY_LIMITS.candidates,
              items: {
                type: "object",
                additionalProperties: false,
                required: ["sound"],
                properties: {
                  sound: { type: "string", description: "A library sound id from find_sounds." },
                  clip: { ...OfferSoundsTool.CLIP_SCHEMA, description: "Optional: a phrase of its own (a kit's groove, a range that suits it)." },
                },
              },
            },
          },
        },
      },
    }, ["parts"]),
    validateFields: (input) => {
      const checked = AgentInquiryInput.offer(input);

      return checked.ok ? null : checked.error;
    },
  });

  static bind(context: MusicToolContext, inquiries: AgentInquiries): NoDawBoundTool
  {
    return {
      ...OfferSoundsTool.definition,
      handle: async (input, handlerContext) => {
        const checked = AgentInquiryInput.offer(input);

        if (!checked.ok) {
          return { ok: false, error: checked.error };
        }

        const built = await OfferSoundsTool.groups(context, checked.value);

        if (!built.ok) {
          return { ok: false, error: built.error };
        }

        if (!handlerContext.isCurrent()) {
          return { ok: false, error: "agent context changed; result discarded" };
        }

        const answer = await inquiries.ask({ kind: "sounds", title: checked.value.title, groups: built.value }, handlerContext.signal);

        return OfferSoundsTool.outcome(built.value, answer);
      },
    };
  }

  private static async groups(context: MusicToolContext, request: SoundOfferRequest): Promise<AgentInquiryChecked<readonly AgentSoundGroup[]>>
  {
    const snapshot = context.snapshot();

    if (!snapshot.ok) {
      return { ok: false, error: snapshot.error };
    }

    const builder = new SoundCandidateBuilder(context);
    const header = SoundCandidatePlans.header(snapshot.score);
    const chords = request.chords ?? SOUND_CANDIDATE_DEFAULT_CHORDS;
    const groups: AgentSoundGroup[] = [];

    for (const part of request.parts) {
      const candidates: AgentSoundCandidate[] = [];

      for (const candidate of part.candidates) {
        try {
          candidates.push(await builder.build({ header, chords, bars: part.bars, role: part.role, sound: candidate.sound, clip: candidate.clip ?? part.clip }));
        } catch (error) {
          return { ok: false, error: `${part.part} / ${candidate.sound}: ${error instanceof Error ? error.message : String(error)}` };
        }
      }

      groups.push({ part: part.part, role: part.role, candidates });
    }

    return { ok: true, value: groups };
  }

  private static outcome(groups: readonly AgentSoundGroup[], answer: AgentInquiryAnswer): NoDawToolOutcome
  {
    switch (answer.kind) {
      case "text":
        return { ok: true, summary: "The user answered in their own words", data: { answer: answer.text, ownWords: true } };

      case "delegate":
        return { ok: true, summary: "The user left the sounds to you", data: { delegated: true, note: "Choose the sounds yourself and go on." } };

      case "sounds":
        return OfferSoundsTool.picked(groups, answer.picks);

      case "option":
        return { ok: false, error: "the user's answer did not match the offer" };

      default:
        return answer satisfies never;
    }
  }

  private static picked(groups: readonly AgentSoundGroup[], picks: readonly AgentSoundPick[]): NoDawToolOutcome
  {
    const ordered = groups.map((group) => picks.find((pick) => pick.part === group.part && group.candidates.some((candidate) => candidate.sound === pick.sound)));
    const complete = picks.length === groups.length && ordered.every((pick) => pick !== undefined);

    if (!complete) {
      return { ok: false, error: "the user's picks did not match the offer: one sound per part" };
    }

    const chosen = ordered.filter((pick) => pick !== undefined);

    return { ok: true, summary: `The user picked ${chosen.map((pick) => `${pick.part}: ${pick.sound}`).join(", ")}`, data: { picks: chosen } };
  }
}
