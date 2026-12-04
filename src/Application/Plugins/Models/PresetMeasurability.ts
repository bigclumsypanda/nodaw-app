import { PLUGIN_SOUND_AUDIBLE_LUFS } from "../Config/PluginSoundWords";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PresetMeasureProgress } from "../Interfaces/PresetMeasureProgress";
import type { PluginIndex } from "./PluginIndex";
import { PresetFileIdentity } from "./PresetFileIdentity";
import { PresetMeasureFailures } from "./PresetMeasureFailures";

export class PresetMeasurability
{
  static measurable(index: Pick<PluginIndex, "plugin" | "presetOffered">, preset: IndexedPreset, requested = false): boolean
  {
    const plugin = index.plugin(preset.pluginId);

    if (plugin === undefined || (plugin.kind !== "instrument" && plugin.kind !== "effect")) {
      return false;
    }

    return (requested || !plugin.bridged) && index.presetOffered(preset);
  }

  static measured(index: Pick<PluginIndex, "plugin">, preset: IndexedPreset): boolean
  {
    return index.plugin(preset.pluginId)?.kind === "effect" ? preset.effect !== undefined : preset.descriptors !== null;
  }

  static silent(index: Pick<PluginIndex, "plugin">, preset: IndexedPreset): boolean
  {
    if (index.plugin(preset.pluginId)?.kind === "effect") {
      return preset.effect !== undefined && preset.effect.levelDb === null;
    }

    return preset.descriptors !== null && (preset.descriptors.lufs === null || preset.descriptors.lufs < PLUGIN_SOUND_AUDIBLE_LUFS);
  }

  static failed(index: Pick<PluginIndex, "plugin">, preset: IndexedPreset, session: ReadonlyMap<string, string>): boolean
  {
    const failedAs = session.get(preset.id);
    const sameFile = failedAs !== undefined && failedAs === PresetFileIdentity.key(preset, index.plugin(preset.pluginId)?.version ?? "");

    return sameFile || PresetMeasureFailures.current(index, preset);
  }

  static progress(
    index: Pick<PluginIndex, "plugin" | "presetOffered" | "allPresets">,
    state: { readonly running: boolean; readonly inFlight: readonly IndexedPreset[]; readonly failed: ReadonlyMap<string, string> },
  ): PresetMeasureProgress
  {
    const plugins = new Map<string, { measurable: number; measured: number; failed: number; silent: number; active: boolean }>();

    for (const preset of index.allPresets()) {
      if (!PresetMeasurability.measurable(index, preset)) {
        continue;
      }

      const entry = plugins.get(preset.pluginId) ?? { measurable: 0, measured: 0, failed: 0, silent: 0, active: false };

      entry.measurable += 1;
      entry.measured += PresetMeasurability.measured(index, preset) ? 1 : 0;
      entry.failed += PresetMeasurability.failed(index, preset, state.failed) ? 1 : 0;
      entry.silent += PresetMeasurability.silent(index, preset) ? 1 : 0;
      plugins.set(preset.pluginId, entry);
    }

    for (const preset of state.inFlight) {
      const entry = plugins.get(preset.pluginId);

      if (entry !== undefined) {
        entry.active = true;
      }
    }

    return { running: state.running, plugins };
  }
}
