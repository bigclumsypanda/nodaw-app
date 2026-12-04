export interface PerceptionReading
{
  readonly planHash: string;
  readonly quality: number;
  readonly enjoyment: number;
  readonly similarity: Readonly<Record<string, number>>;
}
