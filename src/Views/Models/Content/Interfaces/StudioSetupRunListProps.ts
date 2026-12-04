import type { StudioSetupRunState } from "@/Application/Content/Interfaces/StudioSetupRunState";

export interface StudioSetupRunListProps
{
  readonly names: ReadonlyMap<string, string>;
  readonly run: StudioSetupRunState;
  readonly onRetry: (key: string) => void;
}
