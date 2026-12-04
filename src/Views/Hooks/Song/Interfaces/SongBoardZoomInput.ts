export interface SongBoardZoomInput
{
  readonly scroller: HTMLDivElement | null;
  readonly bars: readonly number[];
  readonly songKey: string;
}
