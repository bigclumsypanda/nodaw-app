export interface AuditionTransportState
{
  readonly track: string;
  readonly playing: boolean;
  readonly loop: { readonly start: number; readonly end: number } | null;
  readonly solo: boolean;
}
