import type { PluginManagerSnapshot } from "@/Application/Plugins/Interfaces/PluginManagerSnapshot";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface WindowsPluginsSectionProps
{
  readonly snapshot: PluginManagerSnapshot;
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
