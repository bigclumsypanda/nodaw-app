export interface AudioClipSeparationView
{
  readonly label: "reading" | "missing" | "failed" | "preparingClip" | "preparingClean" | "waitingClean" | "cleanUnavailable" | "playingClean" | "playingFast" | "playingFastNoPack" | "ready";
  readonly percent: number;
  readonly busy: boolean;
  readonly noPack: boolean;
}
