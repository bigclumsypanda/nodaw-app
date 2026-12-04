export interface PluginSoundNaming
{
  readonly track: string;
  readonly target: "sound" | "chain";
  readonly sound: string;
  readonly name: string;
  readonly description: string;
}
