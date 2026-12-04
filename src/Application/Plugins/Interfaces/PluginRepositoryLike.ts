import type { PluginEffectDescriptors, PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";

import type { PresetFile } from "../Types/PresetFile";
import type { IndexedPlugin } from "./IndexedPlugin";
import type { IndexedPreset } from "./IndexedPreset";
import type { PresetMeasureFailure } from "./PresetMeasureFailure";

export interface PluginRepositoryLike
{
  load(): Promise<{ readonly plugins: IndexedPlugin[]; readonly presets: IndexedPreset[] }>;
  replace(plugins: readonly IndexedPlugin[], presets: readonly IndexedPreset[]): Promise<void>;
  saveDescriptors(presetId: string, descriptors: PluginSoundDescriptors, measuredAs?: PresetFile): Promise<void>;
  saveEffect(presetId: string, effect: PluginEffectDescriptors, measuredAs?: PresetFile): Promise<void>;
  saveFailure(presetId: string, failure: PresetMeasureFailure | null, measuredAs?: PresetFile): Promise<void>;
  forgetMeasurement(presetId: string): Promise<void>;
}
