export interface PluginSoundRequest
{
  readonly track: string;
  readonly preset: string | null;
  readonly params: Readonly<Record<string, unknown>> | null;
}
