export interface PlaybackFormPart
{
  readonly section: string;
  readonly occurrence: number;
  readonly variant: string | null;
  readonly label: string;
  readonly startFrame: number;
  readonly endFrame: number;
}
