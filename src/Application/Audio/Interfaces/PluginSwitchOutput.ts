import type { PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";

export type PluginSwitchOutput = Exclude<PluginArticulationOutput, { readonly type: "route" }>;
