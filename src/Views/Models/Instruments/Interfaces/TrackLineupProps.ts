import type { TrackInstrumentSource } from "@/Application/Instruments/Interfaces/TrackInstrumentSource";

import type { TrackBadgeSize } from "../Types/TrackBadgeSize";

export interface TrackLineupProps
{
  readonly tracks: readonly TrackInstrumentSource[];
  readonly max?: number;
  readonly size?: TrackBadgeSize;
  readonly className?: string;
  readonly testId?: string;
}
