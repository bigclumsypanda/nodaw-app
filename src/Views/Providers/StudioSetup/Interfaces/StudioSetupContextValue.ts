import type { StudioSetupItem } from "@/Application/Content/Interfaces/StudioSetupItem";
import type { StudioSetupRunState } from "@/Application/Content/Interfaces/StudioSetupRunState";

export interface StudioSetupContextValue
{
  readonly open: () => void;
  readonly items: readonly StudioSetupItem[];
  readonly run: StudioSetupRunState;
  readonly names: ReadonlyMap<string, string>;
  readonly freeBytes: number | null;
  readonly answered: boolean;
  readonly refresh: () => void;
  readonly install: (keys: readonly string[], acceptedTerms: boolean) => void;
  readonly skip: () => void;
  readonly retry: (key: string) => void;
  readonly cancel: () => void;
  readonly abandon: () => void;
  readonly openLicence: (url: string) => void;
  readonly projectOpen: boolean;
  readonly done: () => void;
}
