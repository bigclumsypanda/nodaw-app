import type { SongAutomationCell } from "./SongAutomationCell";

export interface SongAutomationLane
{
  readonly target: string;
  readonly cells: readonly SongAutomationCell[];
}
