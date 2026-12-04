import type { PluginsContextValue } from "@/Views/Providers/Plugins/Interfaces/PluginsContextValue";

import type { MissingPluginActionsProps } from "./MissingPluginActionsProps";

export interface MissingPluginButtonsProps extends MissingPluginActionsProps
{
  readonly plugins: PluginsContextValue;
}
