import type { TrackChainControl } from "./TrackChainControl";

export interface TrackChainView
{
  readonly owner: string;
  readonly requested: string | null;
  readonly soundDefault: string | null;
  readonly effective: string | null;
  readonly description: string;
  readonly stages: readonly string[];
  readonly controls: readonly TrackChainControl[];
  readonly deadTargets: readonly string[];
}
