import { describe, expect, it } from "vitest";

import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const ramp = (section: string, from: number, to: number, occurrence: number | null = null) => ({
  kind: "setAutomation" as const,
  lane: { track: "pad", target: "filter", section, occurrence, points: [{ bar: 1, beat: 1, value: from }, { bar: null, beat: 1, value: to }], shape: null },
});

describe("automation score commands", () => {
  it("writes one line per track, target and section address and replaces it on the next write", () => {
    const first = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [ramp("A", 0.8, 0)]);
    const text = first.ok ? first.text : "";
    const second = ScoreTransactionEngine.applyBatch(text, [ramp("A", 0.5, 0), ramp("A", 1, 0, 2)]);

    expect(text).toContain("auto pad.filter A 0.8 -> 0");
    expect(second.ok && second.text).toContain("auto pad.filter A 0.5 -> 0");
    expect(second.ok && second.text).toContain("auto pad.filter A#2 1 -> 0");
    expect(second.ok && second.text).not.toContain("0.8 -> 0");
  });

  it("refuses unknown tracks, sections, occurrences and points past the section", () => {
    const refused = [
      { ...ramp("A", 0, 1), lane: { ...ramp("A", 0, 1).lane, track: "ghost" } },
      ramp("nowhere", 0, 1),
      ramp("A", 0, 1, 7),
      { kind: "setAutomation" as const, lane: { ...ramp("A", 0, 1).lane, points: [{ bar: 12, beat: 1, value: 0 }] } },
      { kind: "setAutomation" as const, lane: { ...ramp("A", 0, 1).lane, target: "wobble" } },
    ];

    for (const command of refused) {
      expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [command]).ok, JSON.stringify(command)).toBe(false);
    }
  });

  it("writes a bus's and the master's lines, and drops a macro's lanes with the macro", () => {
    const written = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [
      { ...ramp("A", -6, 0), lane: { ...ramp("A", -6, 0).lane, track: "bus:drums", target: "level" } },
      { ...ramp("B", 0, 1), lane: { ...ramp("B", 0, 1).lane, track: "master" } },
      { kind: "setMacro", track: "pad", name: "swell", target: "mix.level", range: "-12..0", defaultValue: "-6" },
      { ...ramp("A", 0, 1), lane: { ...ramp("A", 0, 1).lane, target: "swell" } },
    ]);

    const text = written.ok ? written.text : "";
    const removed = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeMacro", track: "pad", name: "swell" }]);

    expect(text).toContain("auto bus:drums.level A -6 -> 0");
    expect(text).toContain("auto master.filter B 0 -> 1");
    expect(text).toContain("auto pad.swell A 0 -> 1");
    expect(removed.ok && removed.text).not.toContain("pad.swell");
    expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ ...ramp("A", 0, 1), lane: { ...ramp("A", 0, 1).lane, track: "bus:strings" } }]).ok).toBe(false);
  });

  it("removes lanes by track, target and section, and drops them with their track", () => {
    const written = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [ramp("A", 0.8, 0), ramp("B", 0, 1)]);
    const text = written.ok ? written.text : "";
    const removed = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeAutomation", track: "pad", target: "filter", section: "B", occurrence: null }]);
    const withoutTrack = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeTrack", track: "pad" }]);

    expect(removed.ok && removed.text).toContain("auto pad.filter A");
    expect(removed.ok && removed.text).not.toContain("auto pad.filter B");
    expect(withoutTrack.ok && withoutTrack.text).not.toContain("auto pad.");
  });

  it("follows form edits: an inserted or removed base occurrence renumbers occurrence lines, a removed section takes its lines", () => {
    const written = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [ramp("A", 0, 1, 2), ramp("intro", 1, 0)]);
    const text = written.ok ? written.text : "";
    const inserted = ScoreTransactionEngine.applyBatch(text, [{ kind: "insertFormEntry", index: 1, section: "A", variant: null, bars: 8 }]);
    const removed = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeFormEntry", index: 1 }]);
    const noIntro = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeFormEntry", index: 0 }]);
    const moved = ScoreTransactionEngine.applyBatch(text, [{ kind: "moveFormEntry", from: 1, to: 2 }]);

    expect(inserted.ok && inserted.text).toContain("auto pad.filter A#3 0 -> 1");
    expect(removed.ok && removed.text).toContain("auto pad.filter A#1 0 -> 1");
    expect(noIntro.ok && noIntro.text).not.toContain("auto pad.filter intro");
    expect(moved.ok).toBe(false);
  });

  it("counts #n over occurrences without a variant and takes whole beats inside the bar", () => {
    const variant = `${EXAMPLE_SCORE.replace("form intro:4 A:8 B:8 A:8 B/calm:8 outro:4", "form intro:4 B:8 B/calm:8")}`;

    expect(ScoreTransactionEngine.applyBatch(variant, [{ ...ramp("B", 0, 1, 2), lane: { ...ramp("B", 0, 1, 2).lane, section: "B", occurrence: 2 } }]).ok).toBe(false);
    expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "setAutomation", lane: { ...ramp("A", 0, 1).lane, points: [{ bar: 1, beat: 5, value: 0 }] } }]).ok).toBe(false);
    expect(ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "setAutomation", lane: { ...ramp("A", 0, 1).lane, points: [{ bar: 1, beat: 2.5, value: 0 }] } }]).ok).toBe(false);
  });

  it("drops an effect parameter's lanes once its slot leaves the chain", () => {
    const withChain = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [
      { kind: "setEffects", target: "pad", slots: [{ kind: "comp", name: "glue", bypass: false, arg: null, bands: [], flags: [], params: { thr: -18 }, words: {} }] },
      {
        kind: "setAutomation",
        lane: { track: "pad", target: "fx.glue.thr", section: "A", occurrence: null, points: [{ bar: 1, beat: 1, value: -30 }, { bar: null, beat: 1, value: -10 }], shape: null },
      },
    ]);

    const text = withChain.ok ? withChain.text : "";
    const removed = ScoreTransactionEngine.applyBatch(text, [{ kind: "removeEffects", target: "pad" }]);

    expect(text).toContain("auto pad.fx.glue.thr A -30 -> -10");
    expect(removed.ok && removed.text).not.toContain("auto pad.fx.glue.thr");
  });
});
