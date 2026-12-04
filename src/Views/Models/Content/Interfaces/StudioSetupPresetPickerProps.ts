import type { StudioSetupItem } from "@/Application/Content/Interfaces/StudioSetupItem";
import type { StudioSetupPreset } from "@/Application/Content/Types/StudioSetupPreset";

export interface StudioSetupPresetPickerProps
{
  readonly items: readonly StudioSetupItem[];
  readonly preset: StudioSetupPreset;
  readonly onPresetChange: (preset: Exclude<StudioSetupPreset, "custom">) => void;
}
