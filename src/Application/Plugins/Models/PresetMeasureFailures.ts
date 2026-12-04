import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginIndex } from "./PluginIndex";

export class PresetMeasureFailures
{
  static current(index: Pick<PluginIndex, "plugin">, preset: IndexedPreset): boolean
  {
    if (preset.failure === undefined) {
      return false;
    }

    const samePlugin = preset.failure.pluginVersion === index.plugin(preset.pluginId)?.version;
    const sameFile = (preset.failure.presetStamp ?? null) === preset.fileStamp;

    return samePlugin && sameFile;
  }
}
