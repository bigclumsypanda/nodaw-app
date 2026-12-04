import type { PluginSoundBatch } from "./PluginSoundBatch";

export interface WriteTracksCapture
{
  readonly batch: PluginSoundBatch;
  readonly handled: ReadonlySet<string>;
}
