import type { AgentSoundCandidate } from "./AgentSoundCandidate";

export interface AgentSoundGroup
{
  readonly part: string;
  readonly role: string;
  readonly candidates: readonly AgentSoundCandidate[];
}
