import type { StudioSetupItem } from "@/Application/Content/Interfaces/StudioSetupItem";
import type { StudioSetupRunState } from "@/Application/Content/Interfaces/StudioSetupRunState";

export interface StudioSetupPanelProps
{
  readonly items: readonly StudioSetupItem[];
  readonly run: StudioSetupRunState;
  readonly names: ReadonlyMap<string, string>;
  readonly freeBytes: number | null;
  readonly answered: boolean;
  readonly onInstall: (keys: readonly string[], acceptedTerms: boolean) => void;
  readonly onSkip: () => void;
  readonly onRetry: (key: string) => void;
  readonly onCancel: () => void;
  readonly onAbandon: () => void;
  readonly onOpenLicence: (url: string) => void;
  readonly projectOpen: boolean;
  readonly onDone: () => void;
}
