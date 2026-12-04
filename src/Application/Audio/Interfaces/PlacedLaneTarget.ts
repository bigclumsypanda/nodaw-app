import type { AutomationTarget } from "../Types/AutomationTarget";
import type { LaneScope } from "../Types/LaneScope";

export interface PlacedLaneTarget
{
  readonly owner: string;
  readonly scope: LaneScope | null;
  readonly target: AutomationTarget;
  readonly exp: boolean;
  readonly value: (value: number) => number;
}
