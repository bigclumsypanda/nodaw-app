import type { PluginExpressionEditor } from "@/Application/Plugins/Models/PluginExpressionEditor";

export interface PluginExpressionPopoverProps
{
  readonly editor: PluginExpressionEditor;
  readonly reference: string;
}
