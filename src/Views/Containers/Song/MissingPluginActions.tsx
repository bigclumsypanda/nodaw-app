import type { MissingPluginActionsProps } from "@/Views/Models/Song/Interfaces/MissingPluginActionsProps";
import { usePlugins } from "@/Views/Providers/Plugins/plugins-context";

import { MissingPluginButtons } from "./MissingPluginButtons";

export function MissingPluginActions({ warnings, onSelectTrack }: MissingPluginActionsProps)
{
  const plugins = usePlugins();
  const missing = warnings.filter((warning) => warning.reason === "missing-plugin" && warning.pluginId !== undefined);

  if (plugins === null || missing.length === 0) {
    return null;
  }

  return <MissingPluginButtons plugins={plugins} warnings={missing} {...(onSelectTrack === undefined ? {} : { onSelectTrack })} />;
}
