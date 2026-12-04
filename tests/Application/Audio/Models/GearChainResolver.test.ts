import { describe, expect, it } from "vitest";

import type { InstrumentChainId } from "@/Application/Audio/Config/InstrumentChainsConfig";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import { GearChainResolver } from "@/Application/Audio/Models/GearChainResolver";
import { InstrumentChainBuilder } from "@/Application/Audio/Models/InstrumentChainBuilder";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const SCORE = ScoreParser.parse({
  text: [
    "song tempo=120",
    "amp plexi = amp-0a1b2c3d-plexi.nam",
    "cab v30 = cab-0a1b2c3d-v30.wav",
    "track gtr sound=emily-guitar/clean role=lead",
    "macro gtr.drive = sound.drive range=0..1 default=0.75",
  ].join("\n"),
});

const REGISTERED = new Set(["amp-0a1b2c3d-plexi.nam", "cab-0a1b2c3d-v30.wav"]);

function resolve(
  amp: string | null,
  cab: string | null,
  chain: InstrumentChainId | null,
  registered: ReadonlySet<string> = REGISTERED,
): { kinds: string[]; makeupDb: number; warnings: RenderPlanWarning[]; params: unknown[] }
{
  const warnings: RenderPlanWarning[] = [];
  const built = chain === null ? { inserts: [], makeupDb: 0 } : { inserts: InstrumentChainBuilder.inserts(chain, {}, 120), makeupDb: -8.5 };
  const result = GearChainResolver.apply({ score: SCORE, track: "gtr", amp, cab, chain: built, macros: SCORE.macros, registered, warnings });

  return {
    kinds: result.inserts.map((insert) => (insert.kind === "airwindows" ? (insert.params as { algorithm: string }).algorithm : insert.kind)),
    makeupDb: result.makeupDb,
    warnings,
    params: result.inserts.map((insert) => insert.params),
  };
}

describe("GearChainResolver", () => {
  it("replaces the chain's amp and cabinet stages with the project's capture and IR", () => {
    const result = resolve("plexi", "v30", "guitar-crunch");

    expect(result.kinds).toEqual(["compressor", "amp", "cab"]);
    expect(result.makeupDb).toBe(0);
    expect(result.params[1]).toMatchObject({ path: "@project/amps/amp-0a1b2c3d-plexi.nam", inputDb: 6, calibrate: true });
    expect(result.params[2]).toMatchObject({ path: "@project/cabs/cab-0a1b2c3d-v30.wav", stereo: false, highCutHz: 16_000 });
  });

  it("joins a chainless track in amp → cabinet order, and `none` drops the chain's stage", () => {
    expect(resolve("plexi", "v30", null).kinds).toEqual(["amp", "cab"]);
    expect(resolve(null, "v30", null).kinds).toEqual(["cab"]);
    expect(resolve("plexi", "none", "guitar-crunch").kinds).toEqual(["compressor", "amp"]);
    expect(resolve(null, "v30", "guitar-crunch")).toMatchObject({ kinds: ["compressor", "GrindAmp", "cab"], makeupDb: 0 });
    expect(resolve(null, null, "guitar-crunch").makeupDb).toBe(-8.5);
  });

  it("puts a capture the chain has no amp for before its cabinet and its time effects", () => {
    expect(resolve("plexi", null, "bass-di").kinds).toEqual(["compressor", "Tube2", "amp", "Cabs2"]);
    expect(resolve("plexi", "v30", "lead-delay").kinds).toEqual(["Tube2", "amp", "cab", "delay"]);
    expect(resolve("plexi", null, "epiano").kinds).toEqual(["Tube2", "amp", "tremolo", "chorus"]);
  });

  it("keeps the chain's own stage and reports a capture the engine does not hold", () => {
    const result = resolve("plexi", null, "guitar-crunch", new Set());

    expect(result.kinds).toEqual(["compressor", "GrindAmp", "Cabs2"]);
    expect(result.warnings).toMatchObject([{ kind: "gear", reason: "missing-gear", track: "gtr" }]);
  });
});
