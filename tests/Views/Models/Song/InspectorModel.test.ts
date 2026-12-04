import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { EMPTY_SONG_SELECTION } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import { InspectorModel } from "@/Views/Models/Song/Models/InspectorModel";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function build(text: string, selection: Partial<SongSelection>)
{
  const score = ScoreParser.parse({ text });
  const bindings = ExpansionEngine.expand(score).macros;

  return InspectorModel.build(score, bindings, { ...EMPTY_SONG_SELECTION, ...selection });
}

function frozenScore(): string
{
  const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } }]);

  if (!result.ok) {
    throw new Error(result.error);
  }

  return result.text;
}

describe("InspectorModel", () => {
  it("resolves the track sound, form context and macro bindings", () => {
    const view = build(EXAMPLE_SCORE, { track: "pad", part: { section: "B", occurrence: 1, variant: "calm" } });

    expect(view.track).toEqual({ name: "pad", sound: "synth/warm-pad", role: "pad", layer: false, parent: null, kind: "preset" });
    expect(view.part).toEqual({ label: "B#1/calm", bars: 8, keyOverride: null, tempoOverride: null });
    expect(view.macros).toHaveLength(1);
    expect(view.macros[0]).toMatchObject({ name: "brightness", target: "sound.cutoff", range: "0.2..0.9", active: true, display: "0.5" });
  });

  it("resolves a layer to its parent's sound and role", () => {
    const view = build(EXAMPLE_SCORE, { track: "drums/intense" });

    expect(view.track).toEqual({ name: "drums/intense", sound: "drum/kit-trap", role: "drums", layer: true, parent: "drums", kind: "preset" });
    expect(view.macros).toEqual([]);
  });

  it("marks a generator macro inactive after the clip freezes", () => {
    const view = build(frozenScore(), { track: "drums" });

    expect(view.macros).toHaveLength(1);
    expect(view.macros[0]).toMatchObject({ name: "energy", target: "gen.density", active: false });
  });

  it("returns nulls for an empty selection", () => {
    const view = build(EXAMPLE_SCORE, {});

    expect(view.track).toBeNull();
    expect(view.part).toBeNull();
    expect(view.macros).toEqual([]);
  });
});
