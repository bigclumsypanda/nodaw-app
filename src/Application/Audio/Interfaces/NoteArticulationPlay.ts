import type { ArticulationSwitch } from "./ArticulationSwitch";

export interface NoteArticulationPlay
{
  readonly name: string;
  readonly layer: number;
  readonly switchTo: ArticulationSwitch | null;
}
