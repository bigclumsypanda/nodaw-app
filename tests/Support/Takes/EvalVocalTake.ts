import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";

import { EVAL_VOCAL_CHORUS, EVAL_VOCAL_VERSE } from "./Config/EvalVocalTakeConfig";
import { SyntheticTake } from "./SyntheticTake";

export class EvalVocalTake
{
  static readonly SHA256 = "e".repeat(64);

  static analysis(): SongAnalysis
  {
    const take = SyntheticTake.analysis({
      tempo: 96,
      tonic: 2,
      mode: "minor",
      sections: [
        { bars: 4, chords: ["2:min"], timbre: 90, loudness: -22, onsets: 2, lyrics: null },
        { ...EVAL_VOCAL_VERSE, lyrics: "the river sleeps beneath a quiet stone" },
        { ...EVAL_VOCAL_CHORUS, lyrics: "rise up rise up and burn the night away" },
        { ...EVAL_VOCAL_VERSE, lyrics: "the lantern waits for someone to come home" },
        { ...EVAL_VOCAL_CHORUS, lyrics: "rise up rise up and burn the night away" },
        { bars: 4, chords: ["2:min"], timbre: 90, loudness: -22, onsets: 2, lyrics: null },
      ],
    });

    return {
      ...take,
      version: 3,
      sha256: EvalVocalTake.SHA256,
      sampleRate: 44_100,
      models: [],
      grid: { ...take.grid, beats: [...take.grid.beats], downbeats: take.bars.map((bar) => bar.start), tempoCurve: take.bars.map(() => 96), firstDownbeat: 0 },
      key: { ...take.key, tonicName: "D" },
      chords: [...take.chords],
      notes: { bass: [...take.notes.bass], vocals: [...take.notes.vocals], other: [...take.notes.other] },
      drums: [...take.drums],
      vocalActivity: [...take.vocalActivity],
      vocalContour: [...take.vocalContour],
      lyrics: { language: "en", segments: take.lyrics.segments.map((segment) => ({ ...segment, confidence: 0.9 })), note: null },
      bars: take.bars.map((bar) => ({ ...bar, chroma: [...bar.chroma], timbre: [...bar.timbre] })),
      stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] },
    };
  }
}
