import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";

const PATCH_TEXT = "osc saw level=0.7 | filter lp cutoff=1200 res=1.1 | env amp a=0.01 d=0.3 s=0.5 r=0.3 -> amp";

function scoreWithPatch(): string
{
  return `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:8\nchords A: I\ntrack lead sound=patch/lead1 role=lead\npatch lead1 = ${PATCH_TEXT}\nlead A line "1 - - -"\n`;
}

describe("score patch lines", () => {
  it("parses, prints and round-trips a patch recipe", () => {
    const score = ScoreParser.parse({ text: scoreWithPatch() });

    expect(score.diagnostics).toEqual([]);
    expect(score.patches).toHaveLength(1);
    expect(score.patches[0]?.name).toBe("lead1");
    expect(score.patches[0]?.text).toBe(PATCH_TEXT);

    const printed = ScorePrinter.print({ score });

    expect(printed).toContain(`patch lead1 = ${PATCH_TEXT}`);
    expect(ScoreParser.parse({ text: printed }).diagnostics).toEqual([]);
  });

  it("rejects invalid ids, duplicate names and forbidden text", () => {
    const cases = [
      `patch Lead = ${PATCH_TEXT}`,
      `patch lead1 = ${PATCH_TEXT}\npatch lead1 = ${PATCH_TEXT}`,
      "patch lead1 = osc saw level=0.7\u0000",
    ];

    for (const patch of cases) {
      const score = ScoreParser.parse({ text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\n${patch}\n` });

      expect(score.diagnostics.length, patch).toBeGreaterThan(0);
    }
  });

  it("applies setPatch and removePatch with referential integrity", () => {
    const base = scoreWithPatch();
    const updated = ScoreTransactionEngine.applyBatch(base, [{ kind: "setPatch", name: "lead1", text: "osc sine level=0.8 | env amp a=0.01 d=0.2 s=0.7 r=0.3 -> amp" }]);

    expect(updated.ok).toBe(true);
    expect(updated.ok ? updated.text : "").toContain("osc sine level=0.8");

    const used = ScoreTransactionEngine.applyBatch(base, [{ kind: "removePatch", name: "lead1" }]);

    expect(used.ok).toBe(false);
    expect(used.ok ? "" : used.error).toContain("used by a track");

    const dangling = ScoreTransactionEngine.applyBatch(base, [
      { kind: "setTrack", track: "lead", sound: "patch/ghost" },
    ]);

    expect(dangling.ok).toBe(false);
    expect(dangling.ok ? "" : dangling.error).toContain("not declared");
  });
});
