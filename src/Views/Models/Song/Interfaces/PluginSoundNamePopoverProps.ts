import type { PluginSoundNamer } from "@/Application/Plugins/Models/PluginSoundNamer";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginSoundNamePopoverProps
{
  readonly naming: PluginSoundNamer;
  readonly track: string;
  readonly target: "sound" | "chain";
  readonly reference: string;
  readonly sound: ProjectPluginSound;
}
