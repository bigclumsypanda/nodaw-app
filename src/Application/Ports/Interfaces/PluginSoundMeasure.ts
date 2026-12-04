export interface PluginSoundSource
{
  readonly pluginId: string;
  readonly file: string;
  readonly stateRef?: string | null;
  readonly origin?: { readonly file?: string | null; readonly key?: string | null } | null;
  readonly params?: Readonly<Record<string, number>>;
}

export interface PluginSoundDescriptors
{
  readonly lufs: number | null;
  readonly centroidHz: number | null;
  readonly attackMs: number;
  readonly sustainDb: number;
  readonly width: number;
  readonly noisiness: number;
  readonly crestDb: number | null;
}

export interface PluginEffectDescriptors
{
  readonly levelDb: number | null;
  readonly brightnessOctaves: number;
  readonly compressionDb: number;
  readonly crestDb: number;
  readonly width: number;
  readonly harmonicsDb: number;
  readonly tailDb: number;
}

export interface PluginMacroProbe
{
  readonly id: number;
  readonly min: number;
  readonly max: number;
}

export interface PluginMacroProbeResult
{
  readonly id: number;
  readonly differenceDb: number;
  readonly audible: boolean;
}
