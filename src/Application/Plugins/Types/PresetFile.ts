import type { IndexedPreset } from "../Interfaces/IndexedPreset";

export type PresetFile = Pick<IndexedPreset, "pluginId" | "location" | "loadKey" | "fileStamp">;
