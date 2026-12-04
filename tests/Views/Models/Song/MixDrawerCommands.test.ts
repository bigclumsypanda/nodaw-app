import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { MacroDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { MixDrawerCommands } from "@/Views/Models/Song/Models/MixDrawerCommands";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const BRIGHTNESS: MacroDef = { track: "pad", name: "brightness", target: "sound.cutoff", range: "0.2..0.9", curve: "exp", defaultValue: "0.5", line: 20 };

describe("MixDrawerCommands", () => {
  it("clamps and rounds fader, pan and mix commits", () => {
    expect(MixDrawerCommands.setLevel("bass", 5.94)).toEqual([{ kind: "setMix", track: "bass", params: { level: 5.9 } }]);
    expect(MixDrawerCommands.setLevel("bass", -100)).toEqual([{ kind: "setMix", track: "bass", params: { level: -60 } }]);
    expect(MixDrawerCommands.setLevel("bass", 100)).toEqual([{ kind: "setMix", track: "bass", params: { level: 12 } }]);
    expect(MixDrawerCommands.setPan("bass", 0.333)).toEqual([{ kind: "setMix", track: "bass", params: { pan: 0.33 } }]);
    expect(MixDrawerCommands.setMixParam("pad", "space", 1.5)).toEqual([{ kind: "setMix", track: "pad", params: { space: 1 } }]);
  });

  it("rewrites the macro in place inside its declared range", () => {
    const commands = MixDrawerCommands.setMacroValue(BRIGHTNESS, 0.75);
    const command = commands[0];

    expect(commands).toHaveLength(1);
    expect(command).toMatchObject({ kind: "setMacro", track: "pad", name: "brightness", target: "sound.cutoff", range: "0.2..0.9", curve: "exp" });

    const outcome = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, commands);

    expect(outcome.ok).toBe(true);

    if (!outcome.ok) {
      return;
    }

    const next = ScoreParser.parse({ text: outcome.text }).macros.find((macro) => macro.track === "pad" && macro.name === "brightness");
    const expected = 0.2 * Math.pow(0.9 / 0.2, 0.75);

    expect(Number.parseFloat(next?.defaultValue ?? "")).toBeCloseTo(expected, 3);
  });

  it("writes the master target and loudness", () => {
    expect(MixDrawerCommands.setMasterTarget("ebu")).toEqual([{ kind: "setMaster", params: { target: "ebu" } }]);
    expect(MixDrawerCommands.setMasterLoudness(-3.04)).toEqual([{ kind: "setMaster", params: { loudness: "-3" } }]);
    expect(MixDrawerCommands.setMasterLoudness(100)).toEqual([{ kind: "setMaster", params: { loudness: "6" } }]);
  });

  it("writes the master reverb space and a clamped room", () => {
    expect(MixDrawerCommands.setMasterReverb("hall")).toEqual([{ kind: "setMaster", params: { reverb: "hall" } }]);
    expect(MixDrawerCommands.setMasterRoom(0.333)).toEqual([{ kind: "setMaster", params: { room: "0.33" } }]);
    expect(MixDrawerCommands.setMasterRoom(4)).toEqual([{ kind: "setMaster", params: { room: "1" } }]);
  });

  it("writes a picked file's profile as a reference line the master points at", () => {
    const commands = MixDrawerCommands.setReference({
      name: "My Mix (Final).WAV",
      asset: "reference-1a2b3c4d.wav",
      profile: { bandsDb: Array.from({ length: 30 }, (_, band) => -20.04 - band), integratedLufs: -9.37, crestDb: 8.12, loudnessRangeLu: 5, width: 0.234, correlation: 0.8 },
    });

    const result = ScoreTransactionEngine.applyBatch("song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:1\n", commands);

    expect(result.ok).toBe(true);
    expect(result.ok && result.text).toContain("reference my-mix-final-wav asset=reference-1a2b3c4d.wav lufs=-9.4 lra=5 crest=8.1 width=0.23 bands=-20,-21,");
    expect(result.ok && result.text).toContain("master reference=my-mix-final-wav");
  });
});
