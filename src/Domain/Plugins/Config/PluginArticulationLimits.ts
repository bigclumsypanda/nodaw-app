import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";

// Mirrored by `src-tauri/src/format/project/plugin_sounds.rs`.
export const PLUGIN_ARTICULATION_LIMITS = {
  maxArticulations: 64,
  maxOutputs: 16,
  maxTitleLength: 64,
} as const;

export const PLUGIN_ARTICULATION_SOURCES: ReadonlyArray<PluginArticulationMap["source"]> = ["vst3", "reabank", "sfz", "manual"];
