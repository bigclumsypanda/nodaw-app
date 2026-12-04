export interface AudioClipView
{
  readonly track: string;
  readonly file: string;
  readonly label: string;
  readonly stem: string;
  readonly asIs: boolean;
  readonly offset: number;
  readonly from: number;
  readonly bars: number;
  readonly at: number;
  readonly beat: number;
  readonly beats: number;
  readonly gain: number;
  readonly semitones: number | null;
  readonly warp: boolean;
  readonly reverse: boolean;
  readonly formants: "keep" | "shift";
  // Fades at the clip's start and end, ms.
  readonly fadeIn: number;
  readonly fadeOut: number;
  readonly muted: boolean;
  readonly separation: "auto" | "clean" | "fast";
  readonly autoSemitones: number | null;
  readonly playing: "clean" | "fast" | null;
  readonly status: "reading" | "refused" | "missing" | "waitingClean" | "preparing" | "failed" | "ready";
  readonly failure: string | null;
  readonly warnings: readonly string[];
  readonly refusal: string | null;
  readonly takeBars: number | null;
  readonly preparedPath: string | null;
  readonly sectionBars: number;
}
