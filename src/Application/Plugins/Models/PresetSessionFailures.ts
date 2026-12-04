import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginIndex } from "./PluginIndex";
import { PresetFileIdentity } from "./PresetFileIdentity";

export class PresetSessionFailures
{
  private static readonly GIVE_UP = 3;

  readonly presets = new Map<string, string>();
  private readonly streaks = new Map<string, number>();

  failed(preset: IndexedPreset, pluginVersion: string): void
  {
    this.presets.set(preset.id, PresetFileIdentity.key(preset, pluginVersion));
    this.streaks.set(preset.pluginId, (this.streaks.get(preset.pluginId) ?? 0) + 1);
  }

  measured(pluginId: string): void
  {
    this.streaks.delete(pluginId);
  }

  gaveUp(pluginId: string): boolean
  {
    return (this.streaks.get(pluginId) ?? 0) >= PresetSessionFailures.GIVE_UP;
  }

  has(presetId: string): boolean
  {
    return this.presets.has(presetId);
  }

  forget(pluginId: string, presetIds: readonly string[]): void
  {
    for (const id of presetIds) {
      this.presets.delete(id);
    }

    this.streaks.delete(pluginId);
  }

  forgetStale(index: Pick<PluginIndex, "preset" | "plugin">): void
  {
    for (const [id, failedAs] of this.presets) {
      const preset = index.preset(id);
      const current = preset === undefined ? null : PresetFileIdentity.key(preset, index.plugin(preset.pluginId)?.version ?? "");

      if (current === failedAs) {
        continue;
      }

      this.presets.delete(id);

      if (preset !== undefined) {
        this.streaks.delete(preset.pluginId);
      }
    }
  }
}
