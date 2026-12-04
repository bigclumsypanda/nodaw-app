import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { Instrument } from "@/Application/Instruments/Types/Instrument";

export interface AgentSoundCandidate
{
  readonly sound: string;
  readonly name: string;
  readonly instrument: Instrument;
  readonly origin: string;
  readonly plan: RenderPlan;
  readonly milliseconds: number;
}
