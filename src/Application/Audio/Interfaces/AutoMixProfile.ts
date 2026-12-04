export interface AutoMixProfile
{
  readonly loudnessLu: Readonly<Record<string, number | null>>;
  readonly tiltDbPerOctave: Readonly<Record<string, number>>;
}
