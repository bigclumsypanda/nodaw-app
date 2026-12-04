import type { AutoMixDecision } from "@/Application/Audio/Interfaces/AutoMixDecision";
import type { AutoMixDecisionKind } from "@/Application/Audio/Interfaces/AutoMixDecisionKind";

export interface MixAutoSectionProps
{
  readonly track: string;
  readonly decision: AutoMixDecision | null;
  readonly onAuto: (on: boolean) => void;
  readonly onDecision: (kind: AutoMixDecisionKind, on: boolean) => void;
}
