import { describe, expect, it } from "vitest";

import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import { DxRecipeParser } from "@/Application/Audio/Models/DxRecipeParser";
import { DxRecipePrinter } from "@/Application/Audio/Models/DxRecipePrinter";
import type { DxParams } from "@/Application/Audio/Types/DxParams";

function problem(text: string): string
{
  const parsed = DxRecipeParser.parse(text);

  return parsed.ok ? "" : parsed.error;
}

describe("six-operator recipes", () => {
  it("print and read back every six-operator preset unchanged", () => {
    const presets = SoundPresetCatalog.presets.filter((preset) => preset.instrument.kind === "dx");

    expect(presets.length).toBeGreaterThanOrEqual(24);

    for (const preset of presets) {
      const params = preset.instrument.params as DxParams;

      expect(DxRecipeParser.parse(DxRecipePrinter.print(params)), preset.id).toEqual({ ok: true, params, gainDb: 0 });
    }
  });

  it("reads a hand-written recipe and leaves unwritten operators silent", () => {
    const parsed = DxRecipeParser.parse("dx algorithm=1 feedback=7\nop1 coarse=1 level=99 rates=99,50,35,60 levels=99,80,0,0\nop2 coarse=3 level=80 left=12,+exp rates=99,60,40,60 levels=99,0,0,0");

    expect(parsed.ok).toBe(true);
    expect(parsed.ok ? parsed.params.operators[1] : null).toMatchObject({ coarse: 3, level: 80, leftDepth: 12, leftCurve: 2 });
    expect(parsed.ok ? parsed.params.operators.slice(2).every((operator) => operator.level === 0) : false).toBe(true);
  });

  it("keeps a copied preset's calibrated gain in the recipe", () => {
    const params = (SoundPresetCatalog.presets.find((preset) => preset.id === "fm/marimba")?.instrument.params ?? null) as DxParams;
    const text = DxRecipePrinter.print(params, " | ", 6.3);

    expect(text).toContain("gain=6.3");
    expect(DxRecipeParser.parse(text)).toEqual({ ok: true, params, gainDb: 6.3 });
    expect(problem("dx gain=30")).toContain("gain must be within -40..24");
  });

  it("explains what is wrong", () => {
    expect(problem("op1 level=99")).toContain("starts with a `dx` line");
    expect(problem("dx algorithm=33")).toContain("algorithm must be a whole number within 1..32");
    expect(problem("dx\nop1 level=99 colour=red")).toContain("unknown key `colour`");
    expect(problem("dx\nop7 level=99")).toContain("unknown line");
    expect(problem("dx\nop1 rates=99,50")).toContain("four whole numbers");
    expect(problem("dx\ndx")).toContain("written twice");
  });
});
