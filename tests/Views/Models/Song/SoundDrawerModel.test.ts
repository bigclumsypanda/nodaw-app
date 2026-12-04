import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SoundDrawerModel } from "@/Views/Models/Song/Models/SoundDrawerModel";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const RECIPE = "osc sine level=0.8 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp";

function build(text: string, track: string, assets: ReadonlyMap<string, string> = new Map())
{
  const score = ScoreParser.parse({ text });
  const bindings = ExpansionEngine.expand(score).macros;

  return SoundDrawerModel.build(score, bindings, assets, track);
}

describe("SoundDrawerModel", () => {
  it("classifies a preset track and offers the declare editor", () => {
    const view = build(EXAMPLE_SCORE, "pad");

    expect(view).toMatchObject({ sound: "synth/warm-pad", kind: "preset", role: "pad" });
    expect(view.editor).toEqual({ kind: "declare", name: "pad-patch", text: "" });
    expect(view.macros).toHaveLength(1);
    expect(view.macros[0]).toMatchObject({ name: "brightness", target: "sound.cutoff", active: true });
  });

  it("opens a declared patch for editing", () => {
    const text = EXAMPLE_SCORE.replace("track pad sound=synth/warm-pad role=pad", `track pad sound=patch/warm role=pad\npatch warm = ${RECIPE}`);

    const view = build(text, "pad");

    expect(view.kind).toBe("patch");
    expect(view.editor).toEqual({ kind: "patch", name: "warm", text: RECIPE });
  });

  it("resolves a project sfx recipe to its asset key", () => {
    const text = EXAMPLE_SCORE.replace("track lead sound=sfz/vcsl/flute role=lead", "track lead sound=sfx/blip role=lead");

    const view = build(text, "lead", new Map([["blip", RECIPE]]));

    expect(view).toMatchObject({ sound: "sfx/blip", kind: "project" });
    expect(view.editor).toEqual({ kind: "project", name: "blip", text: RECIPE });
  });

  it("inherits a layer's sound from its parent", () => {
    const view = build(EXAMPLE_SCORE, "drums/intense");

    expect(view).toMatchObject({ sound: "drum/kit-trap", kind: "preset", role: "drums" });
    expect(view.macros).toEqual([]);
  });

  it("returns an empty view for an unknown track", () => {
    const view = build(EXAMPLE_SCORE, "ghost");

    expect(view).toEqual({ sound: "", kind: "none", role: "", macros: [], editor: { kind: "none" } });
  });
});
