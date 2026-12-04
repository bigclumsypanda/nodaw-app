import type { PeqBand } from "@/Application/Audio/Types/PeqBand";

import type { AutoMasterLoudness } from "./AutoMasterLoudness";
import type { AutoMixTrackState } from "./AutoMixTrackState";

export interface AutoMasterReport
{
  readonly tone: "auto" | "off";
  readonly state: AutoMixTrackState;
  readonly profile: string;
  readonly reference: string | null;
  readonly bands: readonly PeqBand[];
  readonly targetBandsDb: readonly number[];
  readonly toleranceDb: readonly number[];
  readonly measuredBandsDb: readonly number[] | null;
  readonly masteredBandsDb: readonly number[] | null;
  readonly loudness: AutoMasterLoudness;
  readonly glue: string;
  readonly width: number;
  readonly monoBelowHz: number | null;
  readonly clip: boolean;
}
