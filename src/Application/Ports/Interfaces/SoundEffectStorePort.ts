export interface SoundEffectStorePort
{
  keepSoundEffectSample(name: string, base64: string): Promise<void>;
  loadSoundEffectSample(name: string): Promise<string>;
  pruneSoundEffectSamples(keep: readonly string[]): Promise<void>;
}
