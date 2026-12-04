import type { PluginEffectDescriptors, PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";

import type { PresetMeasureFailure } from "./PresetMeasureFailure";

export interface IndexedPreset
{
  readonly id: string;
  readonly pluginId: string;
  readonly name: string;
  readonly location: string | null;
  readonly loadKey: string | null;
  readonly fileStamp: string | null;
  readonly category: string | null;
  readonly tags: readonly string[];
  readonly creator: string | null;
  readonly description: string | null;
  readonly role: string | null;
  readonly descriptors: PluginSoundDescriptors | null;
  readonly effect?: PluginEffectDescriptors;
  readonly failure?: PresetMeasureFailure;
}
