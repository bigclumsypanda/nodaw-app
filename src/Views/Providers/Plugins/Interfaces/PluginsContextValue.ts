import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface PluginsContextValue
{
  readonly services: PluginServices;
  readonly openPage: () => void;
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
