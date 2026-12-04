import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { TrackChainModel } from "@/Views/Models/Song/Models/TrackChainModel";

const SCORE = ScoreParser.parse({
  text: [
    "song tempo=120",
    "amp plexi = amp-0a1b2c3d-plexi.nam",
    "cab v30 = cab-0a1b2c3d-v30.wav",
    "track gtr sound=synth/warm-pad role=lead chain=guitar-crunch amp=plexi cab=v30",
    "track keys sound=synth/warm-pad role=keys chain=guitar-crunch amp=none",
    "macro keys.drive = sound.drive range=0..1 default=0.5",
  ].join("\n"),
});

const REGISTERED = new Set(["amp-0a1b2c3d-plexi.nam", "cab-0a1b2c3d-v30.wav"]);

describe("TrackChainModel", () => {
  it("shows the capture and IR that play in place of the chain's amp and cabinet, with their controls", () => {
    const gtr = TrackChainModel.of(SCORE, "gtr", null, REGISTERED);

    expect(gtr?.stages).toEqual(["compressor", "amp · plexi", "cab · v30"]);
    expect(gtr?.controls).toEqual(expect.arrayContaining([{ name: "drive", target: "sound.drive", value01: 0.5 }, { name: "tone", target: "sound.tone", value01: 1 }]));
  });

  it("keeps the chain's own stages for a file the engine does not hold, and drops the amp for none", () => {
    expect(TrackChainModel.of(SCORE, "gtr", null)?.stages).toEqual(["compressor", "GrindAmp", "Cabs2"]);

    const keys = TrackChainModel.of(SCORE, "keys", null, REGISTERED);

    expect(keys?.stages).toEqual(["compressor", "Cabs2"]);
    expect(keys?.deadTargets).toEqual(["sound.drive"]);
  });

  it("gives a scratch track's deck no sound default: its own chain and cabinet play, with their controls", () => {
    const deck = (track: string): string =>
      [
        "song tempo=120",
        "form A:1",
        "cab v30 = cab-0a1b2c3d-v30.wav",
        track,
        'scr A scratch "baby" sample=synth/warm-pad',
        "macro scr.cut = sound.cutoff range=0..1 default=0.5",
      ].join("\n");

    const plain = TrackChainModel.of(ScoreParser.parse({ text: deck("track scr sound=synth/warm-pad role=fx") }), "scr", null);
    const chained = TrackChainModel.of(ScoreParser.parse({ text: deck("track scr sound=synth/warm-pad role=fx chain=pad-lush cab=v30") }), "scr", null, REGISTERED);

    expect([plain?.soundDefault, plain?.effective, plain?.stages, plain?.controls]).toEqual([null, null, [], []]);
    expect(chained?.effective).toBe("pad-lush");
    expect(chained?.controls.map((control) => control.target).sort()).toEqual(["sound.drive", "sound.motion", "sound.tone"]);
  });
});
