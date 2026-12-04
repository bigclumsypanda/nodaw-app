import type { ArticulationSwitch } from "./ArticulationSwitch";

export interface SoundArticulationForm extends ArticulationSwitch
{
  readonly layer: { readonly path: string; readonly gainDb: number } | null;
}
