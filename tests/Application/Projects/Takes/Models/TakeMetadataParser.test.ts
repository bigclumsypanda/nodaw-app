import { describe, expect, it } from "vitest";

import { TakeMetadataParser } from "@/Application/Projects/Takes/Models/TakeMetadataParser";

describe("TakeMetadataParser", () => {
  it("reads an ACE-Step file: tempo, key, meter and the tagged lyric sections in order", () => {
    const metadata = TakeMetadataParser.parse(JSON.stringify({
      caption: "dream pop",
      bpm: 100,
      keyscale: "F# minor",
      timesignature: "4",
      lyrics: "[Intro]\n\n[Verse 1]\nWalking down\nthe road\n[Chorus]\nLook around you\n[Pre-Chorus]\nhold on",
    }));

    expect(metadata).toEqual({
      tempo: 100,
      key: { tonic: 6, mode: "minor" },
      meter: { beatsPerBar: 4, beatUnit: 4 },
      sections: [
        { tag: "Intro", lines: [] },
        { tag: "Verse 1", lines: ["Walking down", "the road"] },
        { tag: "Chorus", lines: ["Look around you"] },
        { tag: "Pre-Chorus", lines: ["hold on"] },
      ],
    });
  });

  it("keeps what it can read and is null for anything that is no such metadata", () => {
    expect(TakeMetadataParser.parse(JSON.stringify({ bpm: "abc", keyscale: "Bb Major", timesignature: "3/4" }))).toEqual({
      tempo: null,
      key: { tonic: 10, mode: "major" },
      meter: { beatsPerBar: 3, beatUnit: 4 },
      sections: [],
    });

    expect(TakeMetadataParser.parse(JSON.stringify({ timesignature: "6" }))?.meter).toEqual({ beatsPerBar: 6, beatUnit: 8 });
    expect(TakeMetadataParser.parse(JSON.stringify({ timesignature: "6/8" }))?.meter).toEqual({ beatsPerBar: 6, beatUnit: 8 });
    expect(TakeMetadataParser.parse(JSON.stringify({ title: "notes" }))).toBeNull();
    expect(TakeMetadataParser.parse("[1, 2]")).toBeNull();
    expect(TakeMetadataParser.parse("not json")).toBeNull();
  });
});
