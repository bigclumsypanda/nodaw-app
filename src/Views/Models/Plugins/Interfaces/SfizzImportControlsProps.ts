import type { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { OAuthLoopbackPort } from "@/Application/Ports/Interfaces/OAuthLoopbackPort";

export interface SfizzImportControlsProps
{
  readonly sfizz: SfizzSoundImporter;
  readonly installed: boolean;
  readonly browser: Pick<OAuthLoopbackPort, "openExternalUrl">;
}
