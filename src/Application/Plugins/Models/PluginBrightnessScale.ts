import { DEFAULT_PLUGIN_BRIGHTNESS, PLUGIN_BRIGHTNESS_MIN_PRESETS, PLUGIN_BRIGHTNESS_QUANTILES, PLUGIN_SOUND_AUDIBLE_LUFS } from "../Config/PluginSoundWords";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginBrightness } from "../Interfaces/PluginBrightness";
import type { PluginIndex } from "./PluginIndex";

export class PluginBrightnessScale
{
  private static readonly scales = new WeakMap<readonly IndexedPreset[], ReadonlyMap<string, PluginBrightness>>();

  static of(index: Pick<PluginIndex, "allPresets">, role: string | null): PluginBrightness
  {
    const presets = index.allPresets();
    let scales = PluginBrightnessScale.scales.get(presets);

    if (scales === undefined) {
      scales = PluginBrightnessScale.measure(presets);
      PluginBrightnessScale.scales.set(presets, scales);
    }

    return scales.get(role ?? "") ?? scales.get("") ?? DEFAULT_PLUGIN_BRIGHTNESS;
  }

  private static measure(presets: readonly IndexedPreset[]): ReadonlyMap<string, PluginBrightness>
  {
    const centroids = new Map<string, number[]>([["", []]]);

    for (const preset of presets) {
      const { descriptors } = preset;

      if (descriptors === null || descriptors.centroidHz === null || (descriptors.lufs ?? Number.NEGATIVE_INFINITY) <= PLUGIN_SOUND_AUDIBLE_LUFS) {
        continue;
      }

      centroids.get("")?.push(descriptors.centroidHz);

      if (preset.role !== null) {
        const role = centroids.get(preset.role) ?? [];

        role.push(descriptors.centroidHz);
        centroids.set(preset.role, role);
      }
    }

    const scales = new Map<string, PluginBrightness>();

    for (const [role, values] of centroids) {
      if (values.length >= PLUGIN_BRIGHTNESS_MIN_PRESETS) {
        scales.set(role, PluginBrightnessScale.quantiles(values.sort((left, right) => left - right)));
      }
    }

    return scales;
  }

  private static quantiles(sorted: readonly number[]): PluginBrightness
  {
    const at = (quantile: number): number => sorted[Math.round(quantile * (sorted.length - 1))] ?? 0;

    return {
      darkHz: at(PLUGIN_BRIGHTNESS_QUANTILES.darkHz),
      warmHz: at(PLUGIN_BRIGHTNESS_QUANTILES.warmHz),
      brightHz: at(PLUGIN_BRIGHTNESS_QUANTILES.brightHz),
      airyHz: at(PLUGIN_BRIGHTNESS_QUANTILES.airyHz),
    };
  }
}
