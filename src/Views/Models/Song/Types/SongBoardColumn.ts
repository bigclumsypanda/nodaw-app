export interface SongBoardColumn
{
  readonly index: number;
  readonly section: string;
  readonly occurrence: number;
  readonly variant: string | null;
  readonly label: string;
  readonly bars: number;
  readonly variants: readonly (string | null)[];
  readonly overriddenVariants: readonly (string | null)[];
  readonly keyOverride: string | null;
  readonly tempoOverride: number | null;
  readonly meterOverride: string | null;
}
