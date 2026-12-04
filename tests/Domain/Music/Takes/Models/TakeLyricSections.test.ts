import { describe, expect, it } from "vitest";

import type { TakeMetadata } from "@/Domain/Music/Takes/Interfaces/TakeMetadata";
import { TakeSketchBuilder } from "@/Domain/Music/Takes/Models/TakeSketchBuilder";
import { SyntheticTake } from "@test/Takes/SyntheticTake";
import type { SyntheticSection } from "@test/Takes/Types/SyntheticSection";

const LOOP: readonly string[] = ["9:min", "5:maj", "0:maj", "7:maj"];

function section(bars: number, lyrics: string | null): SyntheticSection
{
  return { bars, chords: LOOP, timbre: 30, loudness: -14, lyrics };
}

function metadata(sections: TakeMetadata["sections"], tempo: number | null = null): TakeMetadata
{
  return { tempo, key: null, meter: null, sections };
}

describe("TakeLyricSections", () => {
  it("places the generator's tagged sections where their words are sung, past misheard words and a tag it did not sing", () => {
    const analysis = SyntheticTake.analysis({
      tempo: 112,
      tonic: 9,
      mode: "minor",
      sections: [
        section(4, null),
        section(8, "i see your window glowing across the frozen square"),
        section(4, "to look down the floor is clear every crack will disappear"),
        section(8, "we live in a city of flats hold me before the lights pass"),
        section(8, "we dance on silver mirrors our shadows never fall"),
        section(8, "we live in a city of glass hold me before the lights pass"),
        section(4, null),
      ],
    });

    const tags = metadata([
      { tag: "Intro - synth arpeggio", lines: [] },
      { tag: "Verse 1", lines: ["I see your window glowing", "Across the frozen square"] },
      { tag: "Pre-Chorus", lines: ["Don't look down, the floor is clear", "Every crack will disappear"] },
      { tag: "Chorus - anthemic", lines: ["We live in a city of glass", "Hold me before the lights pass"] },
      { tag: "Verse 2", lines: ["We dance on silver mirrors", "Our shadows never fall"] },
      { tag: "Bridge", lines: ["Every tower rings your name", "Every window burns the same"] },
      { tag: "Chorus - anthemic", lines: ["We live in a city of glass", "Hold me before the lights pass"] },
      { tag: "Outro - fade out", lines: [] },
    ]);

    const result = TakeSketchBuilder.build({ name: "glass-city.flac", analysis, metadata: tags });

    expect(result.sections.map((entry) => `${entry.name}:${entry.startBar}+${entry.bars}`)).toEqual([
      "intro:1+4",
      "verse:5+8",
      "prechorus:13+4",
      "chorus:17+8",
      "verse2:25+8",
      "chorus:33+8",
      "outro:41+4",
    ]);

    expect(result.confidence.structure).toBeCloseTo(5 / 6, 2);
  });

  it("counts the beats of a take heard at half its written tempo at the metadata's tempo", () => {
    const analysis = SyntheticTake.analysis({ tempo: 70, tonic: 4, mode: "minor", sections: [section(8, null)] });
    const result = TakeSketchBuilder.build({ name: "provoda.flac", analysis, metadata: metadata([], 140) });

    expect(result.sections.reduce((sum, entry) => sum + entry.bars, 0)).toBe(16);
    expect(result.card).toContain("The analysis heard 70 BPM; its beats are counted at the metadata's 140.");
  });
});
