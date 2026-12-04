import { describe, expect, it } from "vitest";

import { PiToolArgumentNormalizer } from "@/Application/Agents/Pi/Models/PiToolArgumentNormalizer";
import { SetSongTool } from "@/Application/Agents/Tools/Music/SetSongTool";

const normalize = (args: Record<string, unknown>): unknown => PiToolArgumentNormalizer.normalize(args, SetSongTool.definition.inputSchema);

describe("ScoreTextArguments", () => {
  it("reads set_song's form, chords and header written as the score's text", () => {
    expect(normalize({ form: "form intro:4 A:8 B/calm:8", chords: "chords A: i7 | IV9\nB/calm: bVII | i", header: "song tempo=92 key=D:dorian meter=3/4 feel.amount=0.5" })).toEqual({
      form: [{ section: "intro", bars: 4 }, { section: "A", bars: 8 }, { section: "B", variant: "calm", bars: 8 }],
      chords: [{ section: "A", symbols: ["i7", "IV9"] }, { section: "B", variant: "calm", symbols: ["bVII", "i"] }],
      header: { tempo: 92, keyTonic: "D", keyMode: "dorian", meterNum: 3, meterDen: 4, feelAmount: 0.5 },
    });

    expect(normalize({ sections: "section turn meter=2/4\nbridge key=G:major tempo=96" })).toEqual({
      sections: [{ section: "turn", meterNum: 2, meterDen: 4 }, { section: "bridge", keyTonic: "G", keyMode: "major", tempo: 96 }],
    });

    expect(normalize({ sections: [{ section: "turn", meter: "2/4" }] })).toEqual({ sections: [{ section: "turn", meterNum: 2, meterDen: 4 }] });

    expect(normalize({ form: ["A:8", "B:4"] })).toEqual({ form: [{ section: "A", bars: 8 }, { section: "B", bars: 4 }] });
  });

  it("leaves JSON, empty text and text of another shape for validation", () => {
    expect(normalize({ form: [{ section: "A", bars: 8 }] })).toEqual({ form: [{ section: "A", bars: 8 }] });
    expect(normalize({ form: "" })).toEqual({ form: "" });
    expect(normalize({ form: "A eight bars" })).toEqual({ form: "A eight bars" });
    expect(normalize({ header: "bpm=120" })).toEqual({ header: "bpm=120" });
    const refused = SetSongTool.definition.validate({ revision: "r", form: "A eight bars" });

    expect(refused.ok ? "" : refused.reason).toContain('"intro:4 A:8 B/calm:8"');
  });
});
