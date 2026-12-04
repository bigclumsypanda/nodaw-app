import type { DrumMap } from "@/Domain/Music/Expansion/Types/DrumLane";

export interface DrumKitBinding
{
  readonly sound: string;
  readonly map: DrumMap;
  readonly readsGm: boolean;
  readonly standIn: boolean;
}
