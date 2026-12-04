export interface SongBoardZoomState
{
  readonly pixelsPerBar: number;
  readonly widths: readonly number[];
  readonly fitMode: boolean;
  readonly zoom: (factor: number) => void;
  readonly fit: () => void;
}
