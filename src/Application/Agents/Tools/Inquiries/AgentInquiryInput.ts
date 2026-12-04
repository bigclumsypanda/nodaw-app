import { AGENT_INQUIRY_LIMITS } from "../../Config/AgentInquiryConfig";
import type { AgentQuestionInquiry } from "../../Interfaces/AgentQuestionInquiry";
import type { SoundCandidateClip } from "../../Interfaces/SoundCandidateClip";
import type { SoundOfferPart } from "../../Interfaces/SoundOfferPart";
import type { SoundOfferRequest } from "../../Interfaces/SoundOfferRequest";
import { SoundCandidatePlans } from "../../Models/SoundCandidatePlans";
import type { AgentInquiryChecked } from "../../Types/AgentInquiryChecked";
import { AgentToolValidation } from "../AgentToolValidation";

// Sound ids and chords go into score text: limit them to score-reference characters so no line break or quote reaches the parser.
export class AgentInquiryInput
{
  static readonly ROLES = ["bass", "pad", "keys", "lead", "arp", "drums", "fx"] as const;
  static readonly CLIP_KINDS = ["chord", "line", "melody", "arp", "drums", "notes", "abc"] as const;
  private static readonly SOUND_ID = /^[A-Za-z0-9][A-Za-z0-9_./+-]*$/u;
  private static readonly CHORDS = /^[^\n\r"]*$/u;

  static question(input: Record<string, unknown>): AgentInquiryChecked<Omit<AgentQuestionInquiry, "id">>
  {
    const question = AgentInquiryInput.text(input["question"], AGENT_INQUIRY_LIMITS.text);
    const options = Array.isArray(input["options"]) ? (input["options"] as unknown[]) : [];
    const recommended = input["recommended"];

    if (question === null) {
      return { ok: false, error: `question must be text of at most ${AGENT_INQUIRY_LIMITS.text} characters` };
    }

    if (options.length === 0 || options.length > AGENT_INQUIRY_LIMITS.options) {
      return { ok: false, error: `options must hold 1 to ${AGENT_INQUIRY_LIMITS.options} answers` };
    }

    const read = options.map((option) => AgentInquiryInput.option(option));

    if (read.some((option) => option === null)) {
      return { ok: false, error: `every option needs a label of at most ${AGENT_INQUIRY_LIMITS.label} characters (and an optional description)` };
    }

    const recommendedIsValid = Number.isInteger(recommended) && Number(recommended) >= 1 && Number(recommended) <= options.length;

    if (!recommendedIsValid) {
      return { ok: false, error: "recommended must be the number of the option you recommend (1-based)" };
    }

    return { ok: true, value: { kind: "question", question, options: read.filter((option) => option !== null), recommended: Number(recommended) - 1 } };
  }

  static offer(input: Record<string, unknown>): AgentInquiryChecked<SoundOfferRequest>
  {
    const title = input["title"] === undefined ? "" : AgentInquiryInput.text(input["title"], AGENT_INQUIRY_LIMITS.text);
    const chords = input["chords"];
    const parts = Array.isArray(input["parts"]) ? (input["parts"] as unknown[]) : [];

    if (title === null) {
      return { ok: false, error: `title must be text of at most ${AGENT_INQUIRY_LIMITS.text} characters` };
    }

    const chordsAreText = AgentToolValidation.nonEmptyString(chords) && chords.length <= AGENT_INQUIRY_LIMITS.text && AgentInquiryInput.CHORDS.test(chords);
    const chordsAreValid = chords === undefined || (chordsAreText && SoundCandidatePlans.chordBars(chords) <= AGENT_INQUIRY_LIMITS.bars.max);

    if (!chordsAreValid) {
      return { ok: false, error: `chords must be one line of at most ${AGENT_INQUIRY_LIMITS.bars.max} bars of chords as the score writes them, one bar per |, e.g. \`i | VI | III | VII\`` };
    }

    if (parts.length === 0 || parts.length > AGENT_INQUIRY_LIMITS.parts) {
      return { ok: false, error: `parts must hold 1 to ${AGENT_INQUIRY_LIMITS.parts} parts` };
    }

    const read: SoundOfferPart[] = [];

    for (const [index, part] of parts.entries()) {
      const checked = AgentInquiryInput.part(part);

      if (!checked.ok) {
        return { ok: false, error: `parts[${index}]: ${checked.error}` };
      }

      read.push(checked.value);
    }

    if (new Set(read.map((part) => part.part.toLowerCase())).size !== read.length) {
      return { ok: false, error: "every part needs a name of its own (e.g. `Rhythm guitar`, `Lead guitar`)" };
    }

    return { ok: true, value: { title, chords: chords === undefined ? null : String(chords), parts: read } };
  }

  private static part(value: unknown): AgentInquiryChecked<SoundOfferPart>
  {
    if (typeof value !== "object" || value === null) {
      return { ok: false, error: "a part is an object" };
    }

    const entry = value as Record<string, unknown>;
    const name = AgentInquiryInput.text(entry["part"], AGENT_INQUIRY_LIMITS.label);
    const role = entry["role"];
    const bars = entry["bars"] ?? AGENT_INQUIRY_LIMITS.bars.default;
    const clip = AgentInquiryInput.clip(entry["clip"]);
    const candidates = Array.isArray(entry["candidates"]) ? (entry["candidates"] as unknown[]) : [];

    if (name === null) {
      return { ok: false, error: "part needs a short name, e.g. `Guitar`" };
    }

    if (!AgentInquiryInput.ROLES.some((known) => known === role)) {
      return { ok: false, error: `role must be one of ${AgentInquiryInput.ROLES.join(", ")}` };
    }

    if (!Number.isInteger(bars) || Number(bars) < 1 || Number(bars) > AGENT_INQUIRY_LIMITS.bars.max) {
      return { ok: false, error: `bars must be 1 to ${AGENT_INQUIRY_LIMITS.bars.max}` };
    }

    if (clip === null) {
      return { ok: false, error: `clip must be a clip as write_tracks takes it ({kind, pattern, params}; kind one of ${AgentInquiryInput.CLIP_KINDS.join(", ")})` };
    }

    if (candidates.length === 0 || candidates.length > AGENT_INQUIRY_LIMITS.candidates) {
      return { ok: false, error: `candidates must hold 1 to ${AGENT_INQUIRY_LIMITS.candidates} sounds` };
    }

    const read = candidates.map((candidate) => AgentInquiryInput.candidate(candidate));

    if (read.some((candidate) => candidate === null)) {
      return { ok: false, error: "every candidate needs a sound id from find_sounds (and an optional clip of its own)" };
    }

    return { ok: true, value: { part: name, role: String(role), bars: Number(bars), clip, candidates: read.filter((candidate) => candidate !== null) } };
  }

  private static candidate(value: unknown): { readonly sound: string; readonly clip: SoundCandidateClip | null } | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const entry = value as Record<string, unknown>;
    const sound = entry["sound"];
    const clip = entry["clip"] === undefined ? undefined : AgentInquiryInput.clip(entry["clip"]);

    if (typeof sound !== "string" || !AgentInquiryInput.SOUND_ID.test(sound) || clip === null) {
      return null;
    }

    return { sound, clip: clip ?? null };
  }

  private static clip(value: unknown): SoundCandidateClip | null
  {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return null;
    }

    const entry = value as Record<string, unknown>;
    const kind = entry["kind"];
    const pattern = entry["pattern"];
    const params = entry["params"];
    const known = AgentInquiryInput.CLIP_KINDS.find((candidate) => candidate === kind);
    const paramsAreValid = params === undefined || (typeof params === "object" && params !== null && !Array.isArray(params));

    if (known === undefined || (pattern !== undefined && typeof pattern !== "string") || !paramsAreValid) {
      return null;
    }

    return {
      kind: known,
      ...(pattern === undefined ? {} : { pattern: String(pattern) }),
      ...(params === undefined ? {} : { params: params as Record<string, string | number | boolean> }),
    };
  }

  private static option(value: unknown): { readonly label: string; readonly description: string } | null
  {
    if (typeof value !== "object" || value === null) {
      return null;
    }

    const entry = value as Record<string, unknown>;
    const label = AgentInquiryInput.text(entry["label"], AGENT_INQUIRY_LIMITS.label);
    const description = entry["description"] === undefined ? "" : AgentInquiryInput.text(entry["description"], AGENT_INQUIRY_LIMITS.description);

    return label === null || description === null ? null : { label, description };
  }

  private static text(value: unknown, limit: number): string | null
  {
    return AgentToolValidation.nonEmptyString(value) && value.length <= limit ? value.trim() : null;
  }
}
