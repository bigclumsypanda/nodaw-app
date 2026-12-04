import type { Instrument } from "@/Application/Instruments/Types/Instrument";

import type { TrackBadgeSize } from "../Types/TrackBadgeSize";

export interface TrackBadgeProps
{
  readonly instrument: Instrument;
  readonly role: string;
  readonly detail?: string;
  readonly size?: TrackBadgeSize;
  readonly className?: string;
  readonly testId?: string;
}
