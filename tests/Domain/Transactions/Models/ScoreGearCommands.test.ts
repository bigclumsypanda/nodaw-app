import { describe, expect, it } from "vitest";

import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";

const BASE = "song tempo=120\ntrack gtr sound=emily-guitar/clean role=lead\n";

describe("amp and cabinet score commands", () => {
  it("needs the alias declared before a track plays it, and declares and assigns in one batch", () => {
    const refused = ScoreTransactionEngine.applyBatch(BASE, [{ kind: "setTrack", track: "gtr", amp: "plexi" }]);

    const accepted = ScoreTransactionEngine.applyBatch(BASE, [
      { kind: "setGear", gear: "amp", alias: "plexi", asset: "amp-0a1b2c3d-plexi.nam" },
      { kind: "setTrack", track: "gtr", amp: "plexi", cab: "none" },
    ]);

    expect(refused.ok).toBe(false);
    expect(accepted.ok && accepted.text).toContain("amp plexi = amp-0a1b2c3d-plexi.nam");
    expect(accepted.ok && accepted.text).toContain("track gtr sound=emily-guitar/clean role=lead amp=plexi cab=none");
  });

  it("refuses an asset of the other kind and keeps an alias a track still plays", () => {
    const declared = ScoreTransactionEngine.applyBatch(BASE, [
      { kind: "setGear", gear: "cab", alias: "v30", asset: "cab-0a1b2c3d-v30.wav" },
      { kind: "setTrack", track: "gtr", cab: "v30" },
    ]);

    const text = declared.ok ? declared.text : "";

    expect(ScoreTransactionEngine.applyBatch(BASE, [{ kind: "setGear", gear: "cab", alias: "v30", asset: "amp-0a1b2c3d-v30.nam" }]).ok).toBe(false);
    expect(ScoreTransactionEngine.applyBatch(text, [{ kind: "removeGear", gear: "cab", alias: "v30" }]).ok).toBe(false);
  });

  it("drops a declaration in the same step once no track plays it", () => {
    const shared = ScoreTransactionEngine.applyBatch(`${BASE}track keys sound=emily-guitar/clean role=keys\n`, [
      { kind: "setGear", gear: "cab", alias: "v30", asset: "cab-0a1b2c3d-v30.wav" },
      { kind: "setTrack", track: "gtr", cab: "v30" },
      { kind: "setTrack", track: "keys", cab: "v30" },
    ]);

    const text = shared.ok ? shared.text : "";
    const one = ScoreTransactionEngine.applyBatch(text, [{ kind: "setTrack", track: "gtr", cab: "none" }]);
    const none = ScoreTransactionEngine.applyBatch(one.ok ? one.text : "", [{ kind: "removeTrack", track: "keys" }]);

    expect(one.ok && one.text).toContain("cab v30 = cab-0a1b2c3d-v30.wav");
    expect(none.ok && none.text).not.toContain("v30");
  });

  it("keeps both captures when one batch swaps them between tracks", () => {
    const declared = ScoreTransactionEngine.applyBatch(`${BASE}track keys sound=emily-guitar/clean role=keys\n`, [
      { kind: "setGear", gear: "amp", alias: "a", asset: "amp-0a1b2c3d-a.nam" },
      { kind: "setGear", gear: "amp", alias: "b", asset: "amp-0b1b2c3d-b.nam" },
      { kind: "setTrack", track: "gtr", amp: "a" },
      { kind: "setTrack", track: "keys", amp: "b" },
    ]);

    const swapped = ScoreTransactionEngine.applyBatch(declared.ok ? declared.text : "", [{ kind: "setTrack", track: "gtr", amp: "b" }, { kind: "setTrack", track: "keys", amp: "a" }]);

    expect(swapped.ok && swapped.text).toContain("amp a = amp-0a1b2c3d-a.nam");
    expect(swapped.ok && swapped.text).toContain("track keys sound=emily-guitar/clean role=keys amp=a");
  });

  it("refuses tracks named after a score line head", () => {
    expect(ScoreTransactionEngine.applyBatch(BASE, [{ kind: "setTrack", track: "amp", sound: "emily-guitar/clean", role: "lead" }]).ok).toBe(false);
  });
});
