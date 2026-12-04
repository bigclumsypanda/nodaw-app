export interface AutoMixStem
{
  readonly track: string;
  readonly role: string;
  readonly bandsDb: readonly number[];
  readonly gainDb: number;
  readonly adjustable: boolean;
}
