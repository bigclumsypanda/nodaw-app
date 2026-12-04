import { describe, expect, it } from "vitest";

import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";
import { SfxVariationGenerator } from "@/Application/Audio/Models/SfxVariationGenerator";
import type { PatchParams } from "@/Application/Audio/Types/PatchParams";

const RECIPE =
  "osc t1 triangle level=0.8 oct=2 | noise n1 level=0.2 | filter f1 lp cutoff=2400 res=1.1 | gain g1 level=0.85 | env amp a=0.001 d=0.05 s=0 r=0.04 -> amp | vary t1.fineCents range=-25..25 | vary f1.cutoffHz range=1800..3200 | vary n1.level range=0.1..0.3";

function parsedRecipe(text: string): PatchParams
{
  const parsed = PatchTextParser.parse(text);

  if (!parsed.ok) {
    throw new Error(parsed.error);
  }

  return { nodes: parsed.nodes, macros: parsed.macros, varies: parsed.varies, glideS: 0 };
}

describe("SfxVariationGenerator", () => {
  it("is deterministic: the same seed reproduces identical variants", () => {
    const params = parsedRecipe(RECIPE);
    const first = SfxVariationGenerator.generate(params, 7, 4);
    const second = SfxVariationGenerator.generate(params, 7, 4);

    expect(first).toEqual(second);
    expect(first).toHaveLength(4);
    expect(first[0]).not.toEqual(first[1]);
    expect(first[1]).not.toEqual(first[2]);
    expect(first[2]).not.toEqual(first[3]);
  });

  it("changes the variants when the seed changes", () => {
    const params = parsedRecipe(RECIPE);
    const seven = SfxVariationGenerator.generate(params, 7, 4);
    const eight = SfxVariationGenerator.generate(params, 8, 4);

    expect(seven).not.toEqual(eight);
  });

  it("samples every vary field within its inclusive range", () => {
    const params = parsedRecipe(RECIPE);
    const variants = SfxVariationGenerator.generate(params, 3, 16);

    for (const variant of variants) {
      for (const declaration of variant.varies) {
        const node = variant.nodes.find((candidate) => candidate.id === declaration.node);

        expect(node, declaration.node).toBeDefined();
        const value = node === undefined ? null : (node as unknown as Record<string, unknown>)[declaration.param];

        expect(typeof value, `${declaration.node}.${declaration.param}`).toBe("number");
        expect(Number(value), `${declaration.node}.${declaration.param}`).toBeGreaterThanOrEqual(declaration.min);
        expect(Number(value), `${declaration.node}.${declaration.param}`).toBeLessThanOrEqual(declaration.max);
      }
    }
  });

  it("bounds count to 1..16", () => {
    const params = parsedRecipe(RECIPE);

    expect(SfxVariationGenerator.generate(params, 1, 0)).toHaveLength(1);
    expect(SfxVariationGenerator.generate(params, 1, 99)).toHaveLength(16);
  });

  it("round-trips every curated recipe through toText and the parser", () => {
    for (const recipe of SFX_RECIPES) {
      const params = parsedRecipe(recipe.text);
      const reparsed = PatchTextParser.parse(SfxVariationGenerator.toText(params));

      expect(reparsed.ok, recipe.id).toBe(true);
      expect(reparsed.ok ? reparsed.nodes : [], recipe.id).toEqual(params.nodes);
      expect(reparsed.ok ? reparsed.macros : [], recipe.id).toEqual(params.macros);
      expect(reparsed.ok ? reparsed.varies : [], recipe.id).toEqual(params.varies);
    }
  });

  it("round-trips a generated variant losslessly", () => {
    const params = parsedRecipe(RECIPE);
    const variant = SfxVariationGenerator.generate(params, 5, 1)[0]!;
    const reparsed = PatchTextParser.parse(SfxVariationGenerator.toText(variant));

    expect(reparsed.ok).toBe(true);
    expect(reparsed.ok ? reparsed.nodes : []).toEqual(variant.nodes);
    expect(reparsed.ok ? reparsed.varies : []).toEqual(variant.varies);
  });

  it("prints zzfx fields with the short aliases the curated recipes use", () => {
    const click = SFX_RECIPES.find((recipe) => recipe.id === "laser")?.text ?? "";
    const coin = SFX_RECIPES.find((recipe) => recipe.id === "coin")?.text ?? "";
    const clickText = SfxVariationGenerator.toText(parsedRecipe(click));
    const coinText = SfxVariationGenerator.toText(parsedRecipe(coin));

    expect(clickText).toContain("zzfx zap v=5");
    expect(clickText).toContain("freq=1700");
    expect(clickText).toContain("svolume=0.85");
    expect(coinText).toContain("rnd=0");
    expect(coinText).toContain("jump=330");
    expect(coinText).toContain("jumptime=0.08");
    expect(clickText).not.toMatch(/\bvolume=/u);
    expect(clickText).not.toMatch(/\bfrequency=/u);
    expect(coinText).not.toMatch(/\bpitchJumpTime=/u);
    expect(PatchTextParser.parse(clickText).ok).toBe(true);
  });

  it("prints tiny sampled values in a form the strict parser reads back", () => {
    const params = parsedRecipe("osc o1 saw level=0.5 | filter f1 lp cutoff=1000 res=1 | vary o1.level range=0.0000001..0.0000002");
    const text = SfxVariationGenerator.toText(SfxVariationGenerator.generate(params, 3, 1)[0]!);
    const again = PatchTextParser.parse(text);

    expect(text).not.toMatch(/\de-\d/u);
    expect(again.ok).toBe(true);
  });
});
