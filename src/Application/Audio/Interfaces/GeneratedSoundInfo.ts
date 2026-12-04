export interface GeneratedSoundInfo
{
  readonly model: string;
  readonly version: string;
  readonly seed: number;
  readonly seconds: number;
  readonly onset?: number;
  readonly prompt: string;
}
