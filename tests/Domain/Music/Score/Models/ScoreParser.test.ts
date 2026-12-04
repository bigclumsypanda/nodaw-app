import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { BATTLE_SCORE, EXAMPLE_SCORE, KEYCHANGE_SCORE, SPEC_EXAMPLE_SCORE } from "@test/ScoreFixtures";

describe("ScoreParser", () => {
  it("parses the reference example without diagnostics", () => {
    const score = ScoreParser.parse({ text: EXAMPLE_SCORE });

    expect(score.diagnostics).toEqual([]);
    expect(score.header).toMatchObject({ tempo: 92, keyTonic: "D", keyMode: "dorian", meterNum: 4, meterDen: 4, swing: 0.12, seed: 7, gen: 1 });
    expect(score.form.map((e) => `${e.section}${e.variant === null ? "" : `/${e.variant}`}#${e.occurrence}:${e.bars}`)).toEqual(["intro#1:4", "A#1:8", "B#1:8", "A#2:8", "B/calm#1:8", "outro#1:4"]);
    expect(score.chords.map((c) => c.symbols)).toEqual([["i7", "IV9", "i7", "bVII"], ["bIII", "bVII", "iv7", "V7sus4"]]);
    expect(score.tracks.map((t) => t.name)).toEqual(["pad", "bass", "drums", "lead"]);
    expect(score.layers.map((l) => l.name)).toEqual(["drums/intense"]);
    expect(score.macros).toHaveLength(2);
    expect(score.mix.map((m) => m.track)).toEqual(["bass", "lead"]);
    expect(score.master).toEqual({ target: "streaming" });

    const kinds = score.clips.map((c) => `${c.track}@${c.section}${c.occurrence === null ? "" : `#${c.occurrence}`}${c.variant === null ? "" : `/${c.variant}`}:${c.kind}`);
    expect(kinds).toEqual(["pad@A:chord", "pad@B:chord", "bass@A:line", "bass@B:line", "drums@A:drums", "drums@B:ref", "lead@B:melody", "lead@A#2:melody", "lead@B/calm:notes"]);
  });

  it("parses the verbatim reference example with an implied drums kind", () => {
    const score = ScoreParser.parse({ text: SPEC_EXAMPLE_SCORE });

    expect(score.diagnostics).toEqual([]);

    const kinds = score.clips.map((c) => `${c.track}@${c.section}${c.occurrence === null ? "" : `#${c.occurrence}`}${c.variant === null ? "" : `/${c.variant}`}:${c.kind}`);
    expect(kinds).toEqual(["pad@A:chord", "pad@B:chord", "bass@A:line", "bass@B:line", "drums@A:drums", "drums@B:ref", "lead@B:melody", "lead@A#2:melody", "lead@B/calm:notes"]);

    const drums = score.clips.find((c) => c.track === "drums" && c.section === "A");

    expect(drums?.pattern).toBe("k . . . s . . k . . k . s . . .");
    expect(drums?.params).toMatchObject({ hats: "x*8", humanize: 0.3 });
  });

  it("accepts the positional pattern before or after params", () => {
    const score = ScoreParser.parse({ text: 'song tempo=120 key=C:major\nform A:1\nchords A: I\ntrack drums sound=x role=drums\ndrums A "k . s ." hats="h*8" humanize=0.2\n' });

    expect(score.diagnostics).toEqual([]);
    expect(score.clips).toHaveLength(1);
    expect(score.clips[0]?.kind).toBe("drums");
    expect(score.clips[0]?.pattern).toBe("k . s .");
    expect(score.clips[0]?.params).toMatchObject({ hats: "h*8", humanize: 0.2 });
  });

  it("asks for an explicit kind when the role names no generator", () => {
    const score = ScoreParser.parse({ text: 'song tempo=120 key=C:major\nform A:1\nchords A: I\ntrack pad sound=x role=pad\npad A "1 . . ."\n' });

    expect(score.clips).toHaveLength(0);
    expect(score.diagnostics.some((d) => d.code === "syntax" && d.hint.includes("role=drums"))).toBe(true);
  });

  it("parses all fixture songs without diagnostics", () => {
    for (const text of [EXAMPLE_SCORE, SPEC_EXAMPLE_SCORE, BATTLE_SCORE, KEYCHANGE_SCORE]) {
      expect(ScoreParser.parse({ text }).diagnostics).toEqual([]);
    }
  });

  it("desugars multi-section addresses into one clip per section", () => {
    const score = ScoreParser.parse({ text: "song tempo=120 key=C:major\nform A:4\nchords A: I\ntrack pad sound=x role=pad\npad A,B chord\n" });

    expect(score.clips.map((c) => c.section)).toEqual(["A", "B"]);
  });

  it("collects several errors per parse with model-facing hints", () => {
    const score = ScoreParser.parse({ text: "song tempo=120 key=C:major bogus=1\nthis line means nothing\nform A:4\nchords A: I\ntrack pad sound=x role=pad\n" });

    expect(score.diagnostics.length).toBeGreaterThanOrEqual(2);
    expect(score.diagnostics.every((d) => d.hint.length > 0)).toBe(true);
    expect(score.form).toHaveLength(1);
  });

  it("rejects the reserved rN pitch space with a hint", () => {
    const score = ScoreParser.parse({ text: 'song tempo=120 key=C:major\nform A:1\nchords A: I\ntrack lead sound=x role=lead\nlead A melody "r3 . . ."\n' });
    const reserved = score.diagnostics.filter((d) => d.code === "reserved-pitch");

    expect(reserved).toHaveLength(1);
    expect(reserved[0]?.hint).toMatch("cN");
  });

  it("parses section overrides for key changes", () => {
    const score = ScoreParser.parse({ text: "song tempo=120 key=C:major\nsection B key=G:mixolydian tempo=100\nform A:4 B:4\n" });

    expect(score.sections).toEqual([{ name: "B", keyTonic: "G", keyMode: "mixolydian", tempo: 100, meterNum: null, meterDen: null, line: 2 }]);
  });

  it("rejects oversized input without parsing", () => {
    const score = ScoreParser.parse({ text: `${"x".repeat(200_001)}` });

    expect(score.diagnostics.some((d) => d.code === "limit-exceeded")).toBe(true);
    expect(score.form).toEqual([]);
  });
});
