import type { TakeNote } from "./TakeNote";

// Mirrors the native `SongAnalysis` shape. Times are seconds, pitches MIDI numbers, pitch classes 0 = C.
export interface TakeAnalysis
{
  readonly durationSeconds: number;
  readonly grid: {
    readonly beats: readonly number[];
    readonly beatsPerBar: number;
    readonly beatUnit: number;
    readonly tempo: number;
    readonly tempoStable: boolean;
  };
  readonly key: { readonly tonic: number; readonly tonicName: string; readonly mode: string; readonly confidence: number };
  readonly chords: readonly {
    readonly start: number;
    readonly end: number;
    readonly label: string;
    readonly root: number | null;
    readonly quality: string;
    readonly bass: number | null;
    readonly confidence: number;
  }[];
  readonly notes: {
    readonly bass: readonly TakeNote[];
    readonly vocals: readonly TakeNote[];
    readonly other: readonly TakeNote[];
  };
  readonly drums: readonly { readonly time: number; readonly lane: string; readonly velocity: number }[];
  readonly vocalActivity: readonly { readonly start: number; readonly end: number }[];
  readonly vocalContour: readonly { readonly start: number; readonly end: number; readonly pitch: number; readonly voiced: number; readonly confidence: number }[];
  readonly lyrics: { readonly language: string | null; readonly segments: readonly { readonly start: number; readonly end: number; readonly text: string }[] };
  readonly bars: readonly {
    readonly start: number;
    readonly end: number;
    readonly chroma: readonly number[];
    readonly chord: string;
    readonly timbre: readonly number[];
    readonly loudness: number;
    readonly vocalLoudness: number;
    readonly vocals: number;
    readonly onsetDensity: number;
  }[];
  readonly vocalSeparation: string;
}
