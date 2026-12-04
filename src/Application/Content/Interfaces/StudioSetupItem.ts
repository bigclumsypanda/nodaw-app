import type { ContentIndexModel } from "@/Application/Ports/Interfaces/ContentIndex";

import type { StudioSetupGroup } from "../Types/StudioSetupGroup";
import type { StudioSetupPreset } from "../Types/StudioSetupPreset";

export interface StudioSetupItem
{
  readonly key: string;
  readonly kind: "pack" | "plugin";
  readonly id: string;
  readonly group: StudioSetupGroup;
  readonly name: string;
  readonly summary: string;
  readonly author: string | null;
  readonly models: readonly ContentIndexModel[];
  readonly licence: string;
  readonly licenceUrl: string | null;
  readonly downloadBytes: number;
  readonly installedBytes: number;
  readonly terms: string | null;
  readonly thirdParty: boolean;
  readonly presets: readonly StudioSetupPreset[];
}
