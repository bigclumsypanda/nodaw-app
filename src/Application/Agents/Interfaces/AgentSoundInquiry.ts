import type { AgentSoundGroup } from "./AgentSoundGroup";

export interface AgentSoundInquiry
{
  readonly id: string;
  readonly kind: "sounds";
  readonly title: string;
  readonly groups: readonly AgentSoundGroup[];
}
