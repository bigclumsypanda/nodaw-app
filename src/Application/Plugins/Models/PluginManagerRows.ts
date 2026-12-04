import type { PluginsPreference } from "@/Application/Preferences/Interfaces/PluginsPreference";

import { INSTRUMENT_KINDS } from "../Config/InstrumentKindsConfig";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginManagerRow } from "../Interfaces/PluginManagerRow";
import type { PresetMeasureProgress } from "../Interfaces/PresetMeasureProgress";
import type { PluginIndex } from "./PluginIndex";
import { PresetMeasurability } from "./PresetMeasurability";

export class PluginManagerRows
{
  static build(index: PluginIndex, preference: PluginsPreference, progress: PresetMeasureProgress | null): PluginManagerRow[]
  {
    const presets = PluginManagerRows.byPlugin(index.allPresets());

    return index.allPlugins().map((plugin): PluginManagerRow => {
      const own = presets.get(plugin.id) ?? [];
      const measure = progress?.plugins.get(plugin.id);

      return {
        id: plugin.id,
        name: plugin.name,
        vendor: plugin.vendor,
        version: plugin.version,
        format: plugin.format,
        kind: plugin.kind,
        path: plugin.path,
        ...PluginManagerRows.status(plugin, index.isDisabled(plugin.id)),
        presets: own.length,
        measured: own.filter((preset) => PresetMeasurability.measured(index, preset)).length,
        measureFailed: measure?.failed ?? 0,
        measuredSilent: measure?.silent ?? 0,
        measuringNow: measure?.active === true,
        measuring: plugin.measuring,
        bridged: plugin.bridged,
        settle: preference.settle?.[plugin.id] ?? "auto",
        quality: PluginManagerRows.quality(index, plugin.id),
      };
    });
  }

  private static byPlugin(presets: readonly IndexedPreset[]): Map<string, IndexedPreset[]>
  {
    const groups = new Map<string, IndexedPreset[]>();

    for (const preset of presets) {
      const group = groups.get(preset.pluginId) ?? [];

      group.push(preset);
      groups.set(preset.pluginId, group);
    }

    return groups;
  }

  private static quality(index: PluginIndex, id: string): PluginManagerRow["quality"]
  {
    const profile = index.profile(id);

    return {
      rating: profile.rating,
      kinds: profile.kinds,
      kindsFrom: profile.kindsFrom,
      disabledKinds: INSTRUMENT_KINDS.filter((kind) => !profile.allowed.includes(kind)),
      product: profile.product,
      container: profile.container,
    };
  }

  private static status(plugin: IndexedPlugin, disabled: boolean): Pick<PluginManagerRow, "status" | "reason">
  {
    if (plugin.status.startsWith("blocklisted")) {
      return { status: "blocked", reason: plugin.status.replace(/^blocklisted:\s*/u, "") };
    }

    if (plugin.status !== "ok") {
      return { status: "failed", reason: plugin.status };
    }

    return { status: disabled ? "disabled" : "ok", reason: null };
  }
}
