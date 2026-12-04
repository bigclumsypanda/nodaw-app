import { useEffect } from "react";

import type { AgentInquiries } from "@/Application/Agents/Models/AgentInquiries";

export function useAssistantRevealOnInquiry(inquiries: AgentInquiries, reveal: () => void): void
{
  useEffect(() =>
    inquiries.subscribe(() => {
      if (inquiries.snapshot().length > 0) {
        reveal();
      }
    }), [inquiries, reveal]);
}
