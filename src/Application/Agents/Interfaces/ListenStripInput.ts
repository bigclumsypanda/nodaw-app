import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { ListenAnalysisResult } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export type ListenView = "strip" | "pianoroll" | "spectrogram" | "waveform";

export interface ListenStripInput
{
  readonly revision: string;
  readonly planHash: string;
  readonly label: string;
  readonly fromFrame: number;
  readonly toFrame: number;
  readonly plan: RenderPlan;
  readonly performed: PerformedScore;
  readonly score: Score;
  readonly analysis: ListenAnalysisResult | null;
  readonly tracks: readonly string[] | null;
  readonly view: ListenView;
  readonly width: number;
  readonly height: number;
  readonly framesAt: (tick: number) => number;
}

export interface NoteSpan
{
  readonly track: string;
  readonly pitch: number;
  readonly from: number;
  readonly to: number;
}
