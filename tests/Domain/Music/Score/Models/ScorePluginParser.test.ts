import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import { PLUGIN_SCORE } from "@test/PluginFixtures";

describe("ScorePluginParser", () => {
  it("parses plugin aliases and prints them back as a fixed point", () => {
    const score = ScoreParser.parse({ text: PLUGIN_SCORE });
    const printed = ScorePrinter.print({ score });

    expect(score.diagnostics).toEqual([]);
    expect(score.plugins).toEqual([{ slug: "tone", id: "org.nodaw.test.tone", line: 3 }]);
    expect(score.tracks[0]?.sound).toBe("plugin/tone/warm");
    expect(score.macros[0]?.target).toBe("sound.param:1");
    expect(printed).toContain("plugin tone = org.nodaw.test.tone\n");
    expect(ScorePrinter.print({ score: ScoreParser.parse({ text: printed }) })).toBe(printed);
  });

  it("reports malformed and duplicate aliases", () => {
    const text = ["song tempo=120", "plugin Tone = org.x", "plugin tone = bad id", "plugin tone = org.x", "plugin tone = org.y"].join("\n");
    const score = ScoreParser.parse({ text });

    expect(score.plugins.map((plugin) => plugin.id)).toEqual(["org.x"]);
    expect(score.diagnostics.map((diagnostic) => diagnostic.message)).toEqual(["Invalid plugin alias `Tone`.", "Invalid plugin line.", "Duplicate plugin alias `tone`."]);
  });

  it("quotes an id that is not reverse-DNS style, as vendors ship them (sforzando)", () => {
    const text = ["song tempo=120", 'plugin sforzando = "com.Plogue Art et Technologie, Inc.sforzando"', 'plugin bad = " leading space"', "plugin bare = com.Plogue Art"].join("\n");
    const score = ScoreParser.parse({ text });
    const printed = ScorePrinter.print({ score });

    expect(score.plugins.map((plugin) => plugin.id)).toEqual(["com.Plogue Art et Technologie, Inc.sforzando"]);
    expect(score.diagnostics).toHaveLength(2);
    expect(printed).toContain('plugin sforzando = "com.Plogue Art et Technologie, Inc.sforzando"\n');
    expect(ScoreParser.parse({ text: printed }).plugins[0]?.id).toBe("com.Plogue Art et Technologie, Inc.sforzando");
  });
});
