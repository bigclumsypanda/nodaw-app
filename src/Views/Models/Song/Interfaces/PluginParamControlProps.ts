import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";

export interface PluginParamControlProps
{
  readonly param: PluginControl;
  readonly label: string;
  readonly testId: string;
  readonly onCommit: (value01: number) => void;
}
