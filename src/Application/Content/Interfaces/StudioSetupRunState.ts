import type { StudioSetupStatus } from "./StudioSetupStatus";

export interface StudioSetupRunState
{
  readonly items: ReadonlyMap<string, StudioSetupStatus>;
  readonly running: boolean;
  readonly stopped: boolean;
}
