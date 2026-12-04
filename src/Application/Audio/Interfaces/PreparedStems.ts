import type { BouncedTrack } from "@/Application/Ports/Interfaces/RenderAheadPort";

export interface PreparedStems
{
  adopt(key: string, bounced: BouncedTrack | null): boolean;
}
