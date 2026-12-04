export interface RollZoom
{
  readonly pixelsPerBar: number | null;
  readonly rowHeight: number;
  readonly zoomWidth: (factor: number) => void;
  readonly zoomHeight: (factor: number) => void;
  readonly fit: () => void;
}
