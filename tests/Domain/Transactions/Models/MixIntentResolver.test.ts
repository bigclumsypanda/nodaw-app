import { describe, expect, it } from "vitest";

import { MIX_INTENT_NAMES, MIX_INTENTS } from "@/Domain/Transactions/Config/MixIntents";
import { MIX_RANGES } from "@/Domain/Transactions/Config/MixRanges";
import { MixIntentResolver } from "@/Domain/Transactions/Models/MixIntentResolver";

describe("MixIntentResolver", () => {
  it("aggregates intent deltas deterministically and additively", () => {
    expect(MixIntentResolver.deltas(["warmer"])).toEqual({ brightness: -0.08, drive: 0.15 });
    expect(MixIntentResolver.deltas(["warmer", "brighter"])).toEqual({ brightness: 0.04, drive: 0.15 });
    expect(MixIntentResolver.deltas(["punchier", "wider"])).toEqual({ punch: 0.2, width: 0.2, space: 0.05 });
    expect(MixIntentResolver.deltas([])).toEqual({});
  });

  it("returns null for unknown words and lists every known word", () => {
    expect(MixIntentResolver.deltas(["ghost"])).toBeNull();
    expect(MIX_INTENT_NAMES).toEqual(["warmer", "further back", "wider", "punchier", "brighter", "closer", "more room"]);
    expect(MIX_INTENT_NAMES).toEqual(Object.keys(MIX_INTENTS));
  });

  it("keeps every delta inside its parameter range", () => {
    for (const moves of Object.values(MIX_INTENTS)) {
      for (const move of moves) {
        const range = MIX_RANGES[move.param];

        expect(range, move.param).toBeDefined();
        expect(Math.abs(move.delta), move.param).toBeLessThanOrEqual((range?.[1] ?? 0) - (range?.[0] ?? 0));
      }
    }
  });
});
