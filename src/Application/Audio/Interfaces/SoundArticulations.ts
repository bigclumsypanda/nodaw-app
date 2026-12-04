import type { SoundArticulationForm } from "./SoundArticulationForm";

export interface SoundArticulations
{
  readonly defaultName: string;
  readonly forms: Readonly<Record<string, SoundArticulationForm>>;
}
