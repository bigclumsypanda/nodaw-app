import { useEffect } from "react";

import type { AgentInquiryAnswer } from "@/Application/Agents/Types/AgentInquiryAnswer";
import { useAgentInquiries } from "@/Views/Hooks/Chat/useAgentInquiries";
import { useCandidateAudition } from "@/Views/Hooks/Chat/useCandidateAudition";
import type { AgentInquiryPanelProps } from "@/Views/Models/Chat/Interfaces/AgentInquiryPanelProps";

import { AgentQuestionCard } from "./AgentQuestionCard";
import { AgentSoundOfferCard } from "./AgentSoundOfferCard";

export function AgentInquiryPanel({ inquiries, session }: AgentInquiryPanelProps)
{
  const open = useAgentInquiries(inquiries);
  const audition = useCandidateAudition(session);
  const stopAudition = audition?.stop;
  const playing = audition?.playing ?? null;

  useEffect(() => {
    if (playing !== null && !open.some((inquiry) => playing.startsWith(`${inquiry.id}/`))) {
      stopAudition?.();
    }
  }, [open, playing, stopAudition]);

  if (open.length === 0) {
    return null;
  }

  const answer = (id: string, value: AgentInquiryAnswer): void => {
    inquiries.answer(id, value);
  };

  return (
    <div className="mb-2 flex min-w-0 flex-col gap-2" data-testid="agent-inquiry-panel">
      {open.map((inquiry) => {
        if (inquiry.kind === "question") {
          return <AgentQuestionCard key={inquiry.id} inquiry={inquiry} onAnswer={(value) => answer(inquiry.id, value)} />;
        }

        return <AgentSoundOfferCard key={inquiry.id} audition={audition} inquiry={inquiry} onAnswer={(value) => answer(inquiry.id, value)} />;
      })}
    </div>
  );
}
