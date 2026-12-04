import { describe, expect, it } from "vitest";

import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { PLUGIN_SCORE } from "@test/PluginFixtures";

describe("plugin score commands", () => {
  it("needs the alias declared before a track plays a plugin sound", () => {
    const base = "song tempo=120\ntrack lead sound=synth/warm-pad role=lead\n";
    const refused = ScoreTransactionEngine.applyBatch(base, [{ kind: "setTrack", track: "lead", sound: "plugin/tone/warm" }]);
    const accepted = ScoreTransactionEngine.applyBatch(base, [{ kind: "setPlugin", slug: "tone", id: "org.nodaw.test.tone" }, { kind: "setTrack", track: "lead", sound: "plugin/tone/warm" }]);

    expect(refused.ok).toBe(false);
    expect(accepted.ok && accepted.text).toContain("plugin tone = org.nodaw.test.tone");
  });

  it("binds plugin parameter macros only on plugin tracks and keeps used aliases", () => {
    const onPlugin = ScoreTransactionEngine.applyBatch(PLUGIN_SCORE, [{ kind: "setMacro", track: "lead", name: "cutoff", target: "sound.param:42", range: "0..1", defaultValue: "0.3" }]);
    const elsewhere = ScoreTransactionEngine.applyBatch(`${PLUGIN_SCORE}track pad sound=synth/warm-pad role=pad\n`, [{ kind: "setMacro", track: "pad", name: "cutoff", target: "sound.param:42" }]);
    const remove = ScoreTransactionEngine.applyBatch(PLUGIN_SCORE, [{ kind: "removePlugin", slug: "tone" }]);

    expect(onPlugin.ok).toBe(true);
    expect(elsewhere.ok).toBe(false);
    expect(remove.ok).toBe(false);
  });
});
