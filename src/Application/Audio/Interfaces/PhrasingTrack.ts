export interface PhrasingTrack
{
  readonly pedal: boolean;
  readonly decays: boolean;
  readonly dynamics: number | null;
  readonly vibrato: number | null;
  readonly fine?: boolean;
}
