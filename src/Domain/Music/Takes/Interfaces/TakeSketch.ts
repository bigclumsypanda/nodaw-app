import type { TakeSection } from "./TakeSection";

export interface TakeSketch
{
  readonly score: string;
  readonly summary: string;
  readonly labels: readonly string[];
  readonly card: string;
  readonly sections: readonly TakeSection[];
  readonly sectionStarts: readonly number[];
  readonly parts: readonly string[];
  readonly details: readonly { readonly section: string; readonly text: string }[];
  readonly confidence: { readonly chords: number; readonly structure: number };
}
