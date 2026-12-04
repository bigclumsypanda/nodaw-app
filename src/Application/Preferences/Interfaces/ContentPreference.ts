import type { StudioSetupPreference } from "./StudioSetupPreference";

export interface ContentPreference
{
  readonly notOffered: readonly string[];
  readonly disabled: readonly string[];
  readonly hiddenInstruments?: readonly string[];
  readonly coreOfferAnswered: boolean;
  readonly acceptedTerms: Readonly<Record<string, string>>;
  readonly soundGeneration: boolean;
  readonly studioSetup: StudioSetupPreference;
}
