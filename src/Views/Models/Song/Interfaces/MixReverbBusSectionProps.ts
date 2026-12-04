import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";

export interface MixReverbBusSectionProps
{
  readonly title: string;
  readonly testId: string;
  readonly space: ReverbSpace;
  readonly room: number;
  readonly onSpace: (space: ReverbSpace) => void;
  readonly onRoom: (room: number) => void;
}
