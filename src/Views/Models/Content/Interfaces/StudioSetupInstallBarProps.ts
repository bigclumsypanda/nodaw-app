import type { StudioSetupItem } from "@/Application/Content/Interfaces/StudioSetupItem";

export interface StudioSetupInstallBarProps
{
  readonly totals: { readonly downloadBytes: number; readonly installedBytes: number; readonly count: number };
  readonly freeBytes: number | null;
  readonly terms: readonly StudioSetupItem[];
  readonly accepted: boolean;
  readonly onAcceptedChange: (accepted: boolean) => void;
  readonly answered: boolean;
  readonly onInstall: () => void;
  readonly onSkip: () => void;
}
