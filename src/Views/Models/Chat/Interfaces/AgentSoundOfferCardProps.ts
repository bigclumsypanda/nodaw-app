import type { AgentSoundInquiry } from "@/Application/Agents/Interfaces/AgentSoundInquiry";
import type { AgentInquiryAnswer } from "@/Application/Agents/Types/AgentInquiryAnswer";

import type { CandidateAudition } from "./CandidateAudition";

export interface AgentSoundOfferCardProps
{
  readonly inquiry: AgentSoundInquiry;
  readonly audition: CandidateAudition | null;
  readonly onAnswer: (answer: AgentInquiryAnswer) => void;
}
