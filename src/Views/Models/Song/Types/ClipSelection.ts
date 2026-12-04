export interface ClipSelection
{
  readonly track: string;
  readonly section: string;
  readonly occurrence: number | null;
  readonly variant: string | null;
}
