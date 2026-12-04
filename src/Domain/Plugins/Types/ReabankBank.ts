import type { PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";

export interface ReabankArticulation
{
  readonly program: number;
  readonly name: string;
  readonly icon: string | null;
  readonly outputs: readonly PluginArticulationOutput[];
  readonly skipped: number;
}

export interface ReabankBank
{
  readonly name: string;
  readonly group: string;
  readonly articulations: readonly ReabankArticulation[];
}
