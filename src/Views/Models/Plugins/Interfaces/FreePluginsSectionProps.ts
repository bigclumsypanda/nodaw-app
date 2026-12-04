import type { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface FreePluginsSectionProps
{
  readonly installer: FreePluginInstaller;
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
