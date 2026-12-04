import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";

export interface MixMasterView
{
  readonly loudnessDb: number;
  readonly target: string | null;
  readonly reverbSpace: ReverbSpace;
  readonly reverbRoom: number;
  readonly roomBusSpace: ReverbSpace;
  readonly roomBusRoom: number;
  readonly roomBusUsed: boolean;
  readonly automix: string;
}
