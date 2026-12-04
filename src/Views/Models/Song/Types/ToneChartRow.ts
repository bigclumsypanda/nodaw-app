export interface ToneChartRow
{
  readonly label: string;
  readonly band: readonly [number, number];
  readonly target: number;
  readonly measured: number | null;
}
