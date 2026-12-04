import type { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import type { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import type { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface PluginsPageProps
{
  readonly manager: PluginManager;
  readonly library: PluginSoundLibrary;
  readonly installer: FreePluginInstaller;
  readonly sfizz: SfizzSoundImporter;
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
