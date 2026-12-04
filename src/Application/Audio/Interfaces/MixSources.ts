import type { StemMeasurementStore } from "../Models/StemMeasurementStore";

import type { PreparedTrackLookup } from "./PreparedTrackLookup";
import type { TakeClipPreparer } from "./TakeClipPreparer";

export interface MixSources
{
  readonly stems: StemMeasurementStore | null;
  readonly takes: TakeClipPreparer | null;
  readonly prepared?: PreparedTrackLookup | null;
  readonly signal?: AbortSignal;
}
