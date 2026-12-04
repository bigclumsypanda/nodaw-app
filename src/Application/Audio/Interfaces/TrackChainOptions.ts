import type { StutterMode } from "@/Application/Audio/Types/StutterMode";
import type { StutterRate } from "@/Application/Audio/Types/StutterRate";

export interface SoundShapingOptions
{
  readonly filter: number | null;
  readonly lowcut: number | null;
  readonly gate: number | null;
  readonly crush: number | null;
  readonly stutter: number | null;
  readonly stutterRate: StutterRate;
  readonly stutterMode: StutterMode;
}

export interface TrackChainOptions
{
  readonly drive: number | null;
  readonly width: number | null;
  readonly punch: number | null;
  readonly duck: number | null;
  readonly duckSource: string | null;
  readonly brightnessTone: number | null;
  readonly echo: number | null;
  readonly texture: number | null;
  readonly tempo: number;
  readonly shaping: SoundShapingOptions | null;
  readonly ownCompressor?: boolean;
  readonly ownLowCut?: boolean;
}
