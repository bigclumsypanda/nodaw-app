import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScratchClipExpander } from "@/Domain/Music/Expansion/Models/ScratchClipExpander";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";

const SONG = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:2\ntrack scr sound=x role=fx\n";

describe("scratch clips", () => {
  it("places one gesture per step, holds with `-`, rests on `.` and loops over the section", () => {
    const score = ScoreParser.parse({ text: `${SONG}scr A scratch "baby . chirp - | transformer*2 . backspin" sample=sfx/lib/x/y from=4b depth=0.7 speed=1.5\n` });
    const performed = ExpansionEngine.expand(score);

    expect(score.diagnostics).toEqual([]);
    expect(performed.events).toEqual([]);

    expect(performed.scratches.map((hit) => [hit.gesture, hit.onsetTick, hit.durationTicks])).toEqual([
      ["baby", 0, 960],
      ["chirp", 1920, 1920],
      ["transformer", 3840, 640],
      ["transformer", 4480, 640],
      ["backspin", 6400, 1280],
    ]);

    expect(performed.scratches[0]?.from).toBe(2);
    expect(performed.scratches[1]?.seconds).toBe(1);
    expect(performed.scratches[0]?.sample).toBe("sfx/lib/x/y");
  });

  it("round-trips through the printer and refuses unknown gestures and parameters", () => {
    const text = `${SONG}scr A scratch sample=take:B stem=vocals from=12.5 gain=-3 "baby . chirp chirp | transformer*4"\n`;
    const score = ScoreParser.parse({ text });

    expect(ScoreParser.parse({ text: ScorePrinter.print({ score }) }).clips).toEqual(score.clips.map((clip) => ({ ...clip, line: expect.any(Number) as number })));

    const bad = ScoreParser.parse({ text: `${SONG}scr A scratch "baby wobble" depth=3 voicing=spread\n` });
    const expanded = ExpansionEngine.expand(bad);

    expect(bad.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(["Invalid scratch clip value `depth=3`.", "Unknown scratch clip parameter `voicing`."]);
    expect(expanded.diagnostics.some((diagnostic) => diagnostic.message === "Unknown scratch gesture `wobble`.")).toBe(true);
    expect(ScoreParser.parse({ text: `${SONG}scr A scratch from=1\n` }).diagnostics[0]?.message).toBe("A scratch clip needs its gestures.");
  });

  it("places gestures as it reads, stops at the event budget and reports the cap", () => {
    const score = ScoreParser.parse({ text: `${SONG}scr A scratch "baby - chirp ." sample=sfx/lib/x/y\n` });
    const clip = score.clips[0]!;
    const budget = { remaining: 3 };
    const started = Date.now();
    const placed = ScratchClipExpander.expand(clip, { ...score.form[0]!, bars: 1_000_000_000 }, { startTick: 0, barTicks: 3840, tempo: 120, tonicPc: 0, budget });

    expect(placed.scratches.map((hit) => [hit.gesture, hit.onsetTick, hit.durationTicks])).toEqual([["baby", 0, 1920], ["chirp", 1920, 960], ["baby", 3840, 1920]]);
    expect(budget.remaining).toBe(0);
    expect(Date.now() - started).toBeLessThan(1000);

    const capped = ExpansionEngine.expand(ScoreParser.parse({ text: SONG.replace("form A:2", "form A:800") + `scr A scratch "${"play ".repeat(128).trim()}" sample=sfx/lib/x/y\n` }));

    expect(capped.scratches).toHaveLength(100_000);
    expect(capped.diagnostics.some((diagnostic) => diagnostic.code === "limit-exceeded")).toBe(true);
  });

  it("keeps a scratch track to scratch clips and refuses scratch clips on layers", () => {
    const mixed = ScoreParser.parse({
      text: `${SONG}chords A: I\nscr A scratch "baby" sample=sfx/lib/x/y\nscr A#2 chord "1"\nlayer scr/hi of scr level=2\nscr/hi A scratch "chirp"\ntrack keys role=keys\nkeys A chord "1"\n`,
    });

    expect(mixed.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "Track `scr` plays scratch clips; this chord clip needs a track of its own.",
      "Scratch clips play on a track, not on layer `scr/hi`.",
      "Track `keys` misses sound or role.",
    ]);

    expect(mixed.clips.map((clip) => [clip.track, clip.kind])).toEqual([["scr", "scratch"], ["keys", "chord"]]);
    expect(mixed.tracks.map((track) => track.name)).toEqual(["scr"]);
  });
});
