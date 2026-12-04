import type { PendingAgentInquiry } from "../Interfaces/PendingAgentInquiry";
import type { AgentInquiry, AgentInquiryDraft } from "../Types/AgentInquiry";
import type { AgentInquiryAnswer } from "../Types/AgentInquiryAnswer";
import { AgentAbort } from "./AgentAbort";

export class AgentInquiries
{
  private pending: readonly PendingAgentInquiry[] = [];
  private open: readonly AgentInquiry[] = [];
  private readonly listeners = new Set<() => void>();
  private next = 1;

  ask(draft: AgentInquiryDraft, signal?: AbortSignal): Promise<AgentInquiryAnswer>
  {
    if (signal?.aborted === true) {
      return Promise.reject(AgentAbort.abortError([signal]));
    }

    const inquiry = { ...draft, id: `inquiry-${this.next++}` } as AgentInquiry;

    return new Promise((resolve, reject) => {
      const abort = (): void => {
        this.remove(inquiry.id);
        reject(AgentAbort.abortError([signal]));
      };

      signal?.addEventListener("abort", abort, { once: true });

      this.pending = [...this.pending, {
        inquiry,
        resolve: (answer) => {
          signal?.removeEventListener("abort", abort);
          resolve(answer);
        },
      }];

      this.changed();
    });
  }

  answer(id: string, answer: AgentInquiryAnswer): boolean
  {
    const entry = this.pending.find((pending) => pending.inquiry.id === id);

    if (entry === undefined) {
      return false;
    }

    this.remove(id);
    entry.resolve(answer);

    return true;
  }

  snapshot(): readonly AgentInquiry[]
  {
    return this.open;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private remove(id: string): void
  {
    this.pending = this.pending.filter((pending) => pending.inquiry.id !== id);
    this.changed();
  }

  private changed(): void
  {
    this.open = this.pending.map((pending) => pending.inquiry);

    for (const listener of this.listeners) {
      listener();
    }
  }
}
