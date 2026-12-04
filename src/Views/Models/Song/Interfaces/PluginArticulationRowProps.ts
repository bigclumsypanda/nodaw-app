import type { PluginArticulation } from "@/Domain/Project/Types/PluginArticulationMap";

export interface PluginArticulationRowProps
{
  readonly name: string;
  readonly articulation: PluginArticulation;
  readonly names: readonly string[];
  readonly onRename: (name: string) => void;
  readonly onChange: (articulation: PluginArticulation) => void;
  readonly onRemove: () => void;
}
