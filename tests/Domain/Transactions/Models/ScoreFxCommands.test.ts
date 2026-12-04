import { describe, expect, it } from "vitest";

import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function slot(kind: string, fields: Partial<FxSlotDef> = {}): FxSlotDef
{
  return { kind, name: null, bypass: false, arg: null, bands: [], flags: [], params: {}, words: {}, ...fields };
}

describe("effect chain score commands", () => {
  it("writes a track's whole chain and replaces it on the next write", () => {
    const first = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{
      kind: "setEffects",
      target: "lead",
      slots: [slot("comp", { params: { thr: -20, ratio: 3 } }), slot("delay", { arg: "1/8.", params: { mix: 0.2 } })],
    }]);

    const text = first.ok ? first.text : "";
    const second = ScoreTransactionEngine.applyBatch(text, [{ kind: "setEffects", target: "lead", slots: [slot("sat", { params: { drive: 3 } })] }]);

    expect(text).toContain("fx lead = comp thr=-20 ratio=3 | delay 1/8. mix=0.2\n");
    expect(second.ok && second.text).toContain("fx lead = sat drive=3\n");
    expect(second.ok && second.text).not.toContain("comp thr=-20");
  });

  it("refuses unknown targets, kinds and out-of-range values", () => {
    const refused = [
      { kind: "setEffects" as const, target: "ghost", slots: [slot("comp")] },
      { kind: "setEffects" as const, target: "lead", slots: [slot("wobble")] },
      { kind: "setEffects" as const, target: "lead", slots: [slot("comp", { params: { ratio: 99 } })] },
      { kind: "setEffects" as const, target: "lead", slots: [] },
    ];

    for (const command of refused) {
      expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [command]).ok, JSON.stringify(command)).toBe(false);
    }
  });

  it("removes a chain, and a removed track takes its chain and the sidechains keyed from it along", () => {
    const written = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [
      { kind: "setEffects", target: "pad", slots: [slot("comp", { words: { sc: "bass" } })] },
      { kind: "setEffects", target: "bass", slots: [slot("sat")] },
    ]);

    const text = written.ok ? written.text : "";
    const removedTrack = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeTrack", track: "bass" }]);
    const removedChain = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeEffects", target: "pad" }]);

    expect(removedTrack.ok && removedTrack.text).toContain("fx pad = comp\n");
    expect(removedTrack.ok && removedTrack.text).not.toContain("fx bass");
    expect(removedChain.ok && removedChain.text).not.toContain("fx pad");
  });

  it("binds a macro to an effect parameter of the chain and keeps it inactive while its slot is gone", () => {
    const glue = { kind: "setEffects" as const, target: "pad", slots: [{ kind: "comp", name: "glue", bypass: false, arg: null, bands: [], flags: [], params: { ratio: 4 }, words: {} }] };
    const macro = (target: string, range: string) => ({ kind: "setMacro" as const, track: "pad", name: "glue", target, range, curve: null, defaultValue: "4" });
    const bound = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [glue, macro("fx.glue.ratio", "1.5..6")]);
    const text = bound.ok ? bound.text : "";

    expect(text).toContain("macro pad.glue = fx.glue.ratio range=1.5..6");
    expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [glue, macro("fx.glue.ratio", "0.5..6")]).ok).toBe(false);
    expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [glue, macro("fx.delay.mix", "0..1")]).ok).toBe(false);

    const removed = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeEffects", target: "pad" }]);
    const removedText = removed.ok ? removed.text : "";

    expect(removedText).toContain("macro pad.glue = fx.glue.ratio range=1.5..6 default=4");
    expect(removed.ok && removed.inactiveMacros).toEqual(["pad.glue"]);

    const restored = ScoreTransactionEngine.applyBatch(removedText, [glue]);

    expect(restored.ok && restored.inactiveMacros).toEqual([]);
  });
});
