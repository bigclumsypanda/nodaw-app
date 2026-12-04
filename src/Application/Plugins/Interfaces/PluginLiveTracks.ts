export interface PluginLiveTracks
{
  keepLive(track: string, live: boolean): Promise<void>;
}
