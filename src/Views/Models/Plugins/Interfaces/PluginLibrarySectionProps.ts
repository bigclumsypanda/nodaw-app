import type { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface PluginLibrarySectionProps
{
  readonly library: PluginSoundLibrary;
  readonly sfizz: SfizzSoundImporter;
  readonly sfizzInstalled: boolean;
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
