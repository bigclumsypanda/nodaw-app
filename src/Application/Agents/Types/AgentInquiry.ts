import type { AgentQuestionInquiry } from "../Interfaces/AgentQuestionInquiry";
import type { AgentSoundInquiry } from "../Interfaces/AgentSoundInquiry";

export type AgentInquiry = AgentQuestionInquiry | AgentSoundInquiry;

export type AgentInquiryDraft = Omit<AgentQuestionInquiry, "id"> | Omit<AgentSoundInquiry, "id">;
