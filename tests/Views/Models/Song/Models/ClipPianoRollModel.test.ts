import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ClipPianoRollModel } from "@/Views/Models/Song/Models/ClipPianoRollModel";

const SCORE = `song tempo=100 key=D:minor meter=4/4 seed=1 gen=1
form intro:4
chords intro: i
track bass sound=synth/sub-bass role=bass
`;

describe("ClipPianoRollModel", () => {
  it("opens an empty clip inside the instrument's playable range, else on C3–B5", () => {
    const parsed = ScoreParser.parse({ text: SCORE });
    const performed = ExpansionEngine.expand(parsed);
    const selection = { track: "bass", section: "intro", occurrence: null, variant: null };

    const bass = ClipPianoRollModel.build(parsed, performed, selection, [16, 64]);

    expect(bass.lowMidi).toBeLessThanOrEqual(28);
    expect(bass.highMidi).toBeLessThan(83);

    const free = ClipPianoRollModel.build(parsed, performed, selection);

    expect(free.lowMidi).toBeLessThanOrEqual(48);
    expect(free.highMidi).toBeGreaterThanOrEqual(83);
  });
});
