import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";

const SONG = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form verse:8 chorus:8 chorus:8
chords verse: i
chords chorus: VI
take B = f3 "takeB.mp3"
track keys sound=synth/warm-pad role=pad
track vox take=B stem=vocals role=lead
keys verse chord "1 . . ."
vox chorus audio from=21 bars=8 gain=-2 semitones=3 separation=auto
vox verse from=5 bars=4 at=5 warp=off formants=shift fade=20
mix vox level=-2 space=0.2
`;

function messages(text: string): string[]
{
  return ScoreParser.parse({ text }).diagnostics.map((diagnostic) => diagnostic.message);
}

describe("audio takes in the score", () => {
  it("parses takes, audio tracks and audio clips and prints them back unchanged", () => {
    const score = ScoreParser.parse({ text: SONG });

    expect(score.diagnostics).toEqual([]);
    expect(score.takes).toEqual([{ name: "B", file: "f3", label: "takeB.mp3", line: 5 }]);
    expect(score.tracks.find((track) => track.name === "vox")).toMatchObject({ sound: "", take: { take: "B", stem: "vocals" }, role: "lead" });
    expect(score.clips.filter((clip) => clip.kind === "audio").map((clip) => clip.params["from"])).toEqual([21, 5]);

    const printed = ScorePrinter.print({ score });

    expect(ScorePrinter.print({ score: ScoreParser.parse({ text: printed }) })).toBe(printed);
    expect(printed).toContain('take B = f3 "takeB.mp3"\n');
    expect(printed).toContain("track vox take=B stem=vocals role=lead\n");
    expect(printed).toContain("vox verse audio from=5 bars=4 at=5 warp=off formants=shift fade=20\n");
  });

  it("places audio clips on every occurrence of their section and plays no notes for them", () => {
    const performed = ExpansionEngine.expand(ScoreParser.parse({ text: SONG }));
    const chorus = performed.audio.filter((clip) => clip.section === "chorus");

    expect(chorus.map((clip) => [clip.occurrence, clip.startTick, clip.bars])).toEqual([[1, 8 * 3840, 8], [2, 16 * 3840, 8]]);
    expect(chorus[0]).toMatchObject({ tempo: 120, meterNum: 4, meterDen: 4, keyTonic: "C", keyMode: "minor" });
    expect(performed.events.every((event) => event.source.track !== "vox")).toBe(true);

    const whole = SONG.replace("form verse:8 chorus:8 chorus:8", "form chorus:8 verse:8 chorus:8").replace("vox chorus audio from=21 bars=8", "vox chorus audio from=1 bars=24");

    expect(ExpansionEngine.expand(ScoreParser.parse({ text: whole })).audio.filter((clip) => clip.section === "chorus").map((clip) => clip.occurrence)).toEqual([1]);
  });

  it("names what an audio track or clip gets wrong", () => {
    const head = "song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1\nform A:4\ntrack pad sound=synth/warm-pad role=pad\n";

    expect(messages(`${head}track vox take=X stem=vocals role=lead\n`)).toEqual(["Track `vox` plays take `X`, which is not declared."]);
    expect(messages(`${head}take B = f3\ntrack vox take=B stem=piano role=lead\n`)).toEqual(["`piano` is not a stem of a take."]);
    expect(messages(`${head}take B = f3\ntrack vox take=B role=lead\n`)).toEqual(["Audio track `vox` needs take, stem and role and no sound."]);
    expect(messages(`${head}pad A audio from=1 bars=2\n`)).toEqual(["Track `pad` is not an audio track."]);
    expect(messages(`${head}take B = f3\ntrack vox take=B stem=vocals role=lead\nvox A melody "1 2"\n`)).toEqual(["Audio track `vox` plays only `audio` clips."]);

    expect(messages(`${head}take B = f3\ntrack vox take=B stem=vocals role=lead\nvox A audio bars=2 pitch=3 warp=maybe "1 2"\n`)).toEqual([
      "Unknown audio clip parameter `pitch`.",
      "Invalid audio clip value `warp=maybe`.",
      "Audio clip misses `from`.",
      "An audio clip has no pattern.",
    ]);

    expect(messages(`${head}take B = f3\ntrack audio take=B stem=original role=keys\naudio A audio warp=off offset=2.5 bars=2\n`)).toEqual([]);

    expect(messages(`${head}take B = f3\ntrack audio take=B stem=original role=keys\naudio A audio from=1 offset=2\n`)).toEqual([
      "Audio clip misses `bars`.",
      "An audio clip names either `from` or `offset`.",
    ]);

    expect(messages(`${head}take 3B = file3\n`)).toEqual(["Invalid take name `3B`."]);
  });
});
