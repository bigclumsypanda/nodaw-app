import type { ReverbSpace } from "../Types/ReverbSpace";

export interface BusReverbBinding
{
  readonly space: string;
  readonly room: string;
  readonly lowCut: string;
  readonly highCut: string;
  readonly defaultSpace: ReverbSpace;
}
