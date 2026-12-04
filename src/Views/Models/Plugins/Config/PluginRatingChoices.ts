import type { PluginQuality } from "@/Application/Plugins/Types/PluginQuality";

export const PLUGIN_RATING_CHOICES = [
  { value: "none", stars: 0 },
  { value: "basic", stars: 1 },
  { value: "good", stars: 2 },
  { value: "pro", stars: 3 },
] as const satisfies readonly { readonly value: PluginQuality | "none"; readonly stars: number }[];
