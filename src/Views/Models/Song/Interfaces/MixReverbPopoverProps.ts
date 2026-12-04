import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";

export interface MixReverbPopoverProps
{
  readonly space: ReverbSpace;
  readonly room: number;
  readonly onSpace: (space: ReverbSpace) => void;
  readonly onRoom: (room: number) => void;
  readonly roomBusSpace: ReverbSpace;
  readonly roomBusRoom: number;
  readonly roomBusUsed: boolean;
  readonly onRoomBusSpace: (space: ReverbSpace) => void;
  readonly onRoomBusRoom: (room: number) => void;
}
