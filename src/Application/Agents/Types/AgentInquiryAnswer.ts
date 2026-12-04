import type { AgentSoundPick } from "../Interfaces/AgentSoundPick";

export type AgentInquiryAnswer = { readonly kind: "option"; readonly index: number } | { readonly kind: "sounds"; readonly picks: readonly AgentSoundPick[] } | {
  readonly kind: "text";
  readonly text: string;
} | { readonly kind: "delegate" };
