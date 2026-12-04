import { describe, expect, it } from "vitest";

import type { PluginSoundDetails } from "@/Application/Plugins/Interfaces/PluginSoundDetails";
import { PluginLaneStart } from "@/Application/Plugins/Models/PluginLaneStart";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const SCORE = "song tempo=120\nform A:1\nplugin comp = org.test.comp\ntrack bass sound=synth/warm-pad role=bass\nfx bass = eq 250:-3 | plugin comp/default\n";

const editor = {
  details: (): Promise<PluginSoundDetails> =>
    Promise.resolve({
      id: "plugin/comp/default",
      plugin: "Comp",
      total: 1,
      params: [{ id: 9, name: "Threshold", group: "", value: -60, text: "-60.00 dB", min: -60, max: 0, range: null, steps: null, main: true }],
    }),
};

describe("PluginLaneStart", () => {
  it("starts a plugin parameter lane where the slot plays it: a bound control, else the plugin's read-back", async () => {
    const start = new PluginLaneStart(editor);
    const plain = ScoreParser.parse({ text: SCORE });
    const bound = ScoreParser.parse({ text: `${SCORE}macro bass.squash = fx.comp.param:9 range=-40..0 default=-24\n` });

    expect(await start.value(plain, "bass", "fx.comp.param:9")).toBe(-60);
    expect(await start.value(bound, "bass", "fx.comp.param:9")).toBe(-24);
    expect(await start.value(plain, "bass", "fx.eq.band1.gain")).toBeNull();
  });

  it("starts where the compiler plays: of two controls on one parameter the last with a number", async () => {
    const start = new PluginLaneStart(editor);
    const two = ScoreParser.parse({ text: `${SCORE}macro bass.a = fx.comp.param:9 range=-60..0 default=-24\nmacro bass.b = fx.comp.param:9 range=-60..0 default=-6\n` });
    const firstWithout = ScoreParser.parse({ text: `${SCORE}macro bass.a = fx.comp.param:9 range=-60..0\nmacro bass.b = fx.comp.param:9 range=-60..0 default=-6\n` });
    const lastWithout = ScoreParser.parse({ text: `${SCORE}macro bass.a = fx.comp.param:9 range=-60..0 default=-24\nmacro bass.b = fx.comp.param:9 range=-60..0\n` });

    expect(await start.value(two, "bass", "fx.comp.param:9")).toBe(-6);
    expect(await start.value(firstWithout, "bass", "fx.comp.param:9")).toBe(-6);
    expect(await start.value(lastWithout, "bass", "fx.comp.param:9")).toBe(-24);
  });
});
