export interface ClipNote
{
  readonly id: string;
  readonly midi: number;
  // Ticks relative to the clip occurrence start.
  readonly onsetTick: number;
  readonly durationTicks: number;
  readonly velocity: number;
  readonly articulation: string | null;
  readonly technique: string | null;
}
