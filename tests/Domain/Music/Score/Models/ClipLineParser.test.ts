import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const HEAD = ["song tempo=100 key=C:major meter=4/4 seed=1 gen=1", "form A:2", "chords A: I | V", "track pad sound=synth/warm-pad role=pad", "track lead sound=synth/saw-lead role=lead"];

const parse = (line: string): ReturnType<typeof ScoreParser.parse> => ScoreParser.parse({ text: [...HEAD, line].join("\n") });

describe("ClipLineParser", () => {
  it("reports a clip parameter no generator reads, with a hint for the common ones", () => {
    const rhythm = parse('pad A chord voicing=spread rhythm="1 . . . 1 . . ."').diagnostics;
    const typo = parse('pad A chord "1 . 1 ." voicng=spread').diagnostics;

    expect(rhythm.map((diagnostic) => diagnostic.code)).toEqual(["unknown-param"]);
    expect(rhythm[0]?.hint).toContain("quoted pattern");
    expect(typo.map((diagnostic) => [diagnostic.code, diagnostic.message])).toEqual([["unknown-param", "Unknown clip parameter `voicng`."]]);
    expect(parse('pad A chord voicing=spread "1 . . . 1 . . ."').diagnostics).toEqual([]);
  });

  it("reports names of Object.prototype like any other unknown parameter, with a string hint", () => {
    for (const name of ["constructor", "toString", "valueOf", "hasOwnProperty", "__proto__"]) {
      const diagnostics = parse(`pad A chord "1 . 1 ." ${name}=x`).diagnostics;

      expect(diagnostics.map((diagnostic) => diagnostic.code), name).toEqual(["unknown-param"]);
      expect(typeof diagnostics[0]?.hint, name).toBe("string");
      expect(JSON.parse(JSON.stringify(diagnostics))).toEqual(diagnostics);
    }
  });

  it("tells a melody written with durations that durations belong to notes", () => {
    const score = parse('lead A melody "a4:1/2 g4:1/2 | e4:1/1"');
    const diagnostics = ExpansionEngine.expand(score).diagnostics;

    expect(score.diagnostics).toEqual([]);
    expect(diagnostics.length).toBeGreaterThan(0);
    expect(diagnostics.every((diagnostic) => diagnostic.message.includes("durations belong to `notes`"))).toBe(true);
  });
});
