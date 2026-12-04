import { describe, expect, it } from "vitest";

import { ListenVocalFollow } from "@/Application/Agents/Models/ListenVocalFollow";
import type { BackingSection } from "@/Application/Agents/Types/BackingSection";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const ANALYSIS = {
  ...SyntheticTake.analysis({
    tempo: 120,
    tonic: 0,
    mode: "major",
    sections: [
      { bars: 8, chords: ["0:maj"], timbre: 1, loudness: -18, vocalLoudness: -26, lyrics: "quiet words", melody: [0, 2, 0, 2] },
      { bars: 8, chords: ["5:maj"], timbre: 5, loudness: -10, vocalLoudness: -14, lyrics: "loud words", melody: [9, 12, 9, 7] },
    ],
  }),
  stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] },
} as unknown as SongAnalysis;

const TAKES: TakeClipSources = {
  take: (fileId) => (fileId === "f3" ? { sha256: "c".repeat(64), name: "take.mp3", analysis: ANALYSIS, metadata: null, stems: { vocals: "a".repeat(64) }, clean: [] } : null),
  prepared: () => undefined,
  failure: () => undefined,
};

const HEAD = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form verse:8 chorus:8
chords verse: I
chords chorus: IV
take B = f3 "take.mp3"
track pad sound=synth/warm-pad role=pad
track bass sound=synth/sub-bass role=bass
`;

function check(text: string, backing: ReadonlyMap<string, BackingSection> | null = null): ReturnType<typeof ListenVocalFollow.findings>
{
  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);
  const plan = RenderPlanCompiler.compile({ score, performed, dependencies: [], takes: TAKES }).plan;

  expect(score.diagnostics).toEqual([]);

  return ListenVocalFollow.findings({ score, performed, plan, framesAt: TempoMapBuilder.build(score, performed).framesAt, takes: TAKES, mix: [], backing });
}

function findings(full: string, thin: string, thinLength = "1/16"): ReturnType<typeof ListenVocalFollow.findings>
{
  return check(`${HEAD}track vox take=B stem=vocals role=lead
vox verse audio from=1 bars=16
pad ${full} notes "c4:1/1"
bass ${full} notes "c2:1/1"
pad ${thin} notes "c4:${thinLength}"
bass ${thin} notes "c2:${thinLength}"
`);
}

describe("ListenVocalFollow", () => {
  it("flags a chorus whose voice peaks over a thinner arrangement than the calm verse's", () => {
    const result = findings("verse", "chorus");

    expect(result.map((finding) => finding.id)).toEqual(["vocal-follow:chorus"]);

    expect(result[0]?.evidence).toMatch(
      /^chorus \(bars 9–16\): voice (high|peak) \(\+[\d.]+ dB against its median sung bar, up to C5\), backing −[\d.]+ dB against the song's median section, [\d.]+ onsets\/bar \(estimated from the score: no render here\): under-arranged against verse \(voice low/u,
    );

    expect(result[0]?.location.bar).toBe(9);
  });

  it("stays silent when the arrangement rises with the voice", () => {
    expect(findings("chorus", "verse")).toEqual([]);
  });

  it("flags a peak chorus arranged just like the calm verse", () => {
    const result = findings("verse", "chorus", "1/1");

    expect(result.map((finding) => finding.id)).toEqual(["vocal-follow:chorus"]);
    expect(result[0]?.evidence).toContain("too little contrast with verse (voice low, backing");
    expect(result[0]?.evidence).toContain("dB fuller than a calmer one's — aim for at least 1.5 dB");
  });

  it("judges by the backing as measured: clip gain the score cannot see decides", () => {
    const same = `${HEAD}track vox take=B stem=vocals role=lead\nvox verse audio from=1 bars=16\npad verse notes "c4:1/1"\npad chorus notes "c4:1/1"\n`;
    const louder = (verse: number, chorus: number): Map<string, BackingSection> => new Map([["verse", { lufs: verse, onsetsPerBar: 4 }], ["chorus", { lufs: chorus, onsetsPerBar: 4 }]]);

    expect(check(same, louder(-24, -12))).toEqual([]);

    const flagged = check(same, louder(-12, -24));

    expect(flagged.map((finding) => finding.id)).toEqual(["vocal-follow:chorus"]);
    expect(flagged[0]?.evidence).toContain("backing −12.0 dB against the song's median section, 4 onsets/bar (the whole song's backing, every section rendered without the vocal tracks");
  });

  it("follows every vocal track: a chorus sung by a second track counts", () => {
    const text = `${HEAD}track verseVox take=B stem=vocals role=lead
track chorusVox take=B stem=vocals role=lead
verseVox verse audio from=1 bars=8
chorusVox chorus audio from=9 bars=8
pad verse notes "c4:1/1"
pad chorus notes "c4:1/16"
`;

    expect(check(text).map((finding) => finding.id)).toEqual(["vocal-follow:chorus"]);
  });

  it("compares a sung section only with sections the voice sings in: an instrumental solo is no calmer voice", () => {
    const analysis = {
      ...SyntheticTake.analysis({
        tempo: 120,
        tonic: 0,
        mode: "major",
        sections: [
          { bars: 8, chords: ["0:maj"], timbre: 1, loudness: -18, vocalLoudness: -26, lyrics: "quiet words", melody: [0, 2, 0, 2] },
          { bars: 8, chords: ["0:maj"], timbre: 3, loudness: -12, lyrics: null },
          { bars: 8, chords: ["5:maj"], timbre: 5, loudness: -10, vocalLoudness: -14, lyrics: "loud words", melody: [9, 12, 9, 7] },
        ],
      }),
      stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] },
    } as unknown as SongAnalysis;

    const takes: TakeClipSources = { ...TAKES, take: (fileId) => (fileId === "f3" ? { ...TAKES.take("f3")!, analysis } : null) };

    const text = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form verse:8 solo:8 chorus:8
chords verse: I
chords solo: I
chords chorus: IV
take B = f3 "take.mp3"
track pad sound=synth/warm-pad role=pad
track vox take=B stem=vocals role=lead
vox verse audio from=1 bars=24
pad verse notes "c4:1/1"
pad solo notes "c4:1/1"
pad chorus notes "c4:1/1"
`;

    const score = ScoreParser.parse({ text });
    const performed = ExpansionEngine.expand(score);
    const plan = RenderPlanCompiler.compile({ score, performed, dependencies: [], takes }).plan;
    const backing = new Map<string, BackingSection>([["verse", { lufs: -24, onsetsPerBar: 2 }], ["solo", { lufs: -12, onsetsPerBar: 6 }], ["chorus", { lufs: -12, onsetsPerBar: 6 }]]);

    expect(ListenVocalFollow.findings({ score, performed, plan, framesAt: TempoMapBuilder.build(score, performed).framesAt, takes, mix: [], backing })).toEqual([]);
  });
});
