import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { SFX_RECIPES } from "@/Application/Audio/Config/SfxRecipesData";
import { PatchTextParser } from "@/Application/Audio/Models/PatchTextParser";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { SfxVariationGenerator } from "@/Application/Audio/Models/SfxVariationGenerator";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const FIXTURE = path.resolve(__dirname, "sfx-variants.fixture.json");
const VARIANT_COUNT = 4;
const VARIANT_SEED = 7;

function variantPlan(id: string, text: string): RenderPlan
{
  const score = ScoreParser.parse({
    text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\nchords A: I\ntrack t sound=patch/${id} role=fx\npatch ${id} = ${text}\nt A line "1"\n`,
  });

  const performed = ExpansionEngine.expand(score);
  const compilation = RenderPlanCompiler.compile({ score, performed, dependencies: [] });

  expect(compilation.warnings, id).toEqual([]);

  return compilation.plan;
}

describe("SFX variants fixture", () => {
  it("matches the curated recipes (regenerate with UPDATE_PRESET_FIXTURE=1)", () => {
    const expected = {
      recipes: SFX_RECIPES.map((recipe) => {
        const parsed = PatchTextParser.parse(recipe.text);

        if (!parsed.ok) {
          throw new Error(`${recipe.id}: ${parsed.error}`);
        }

        const variants = SfxVariationGenerator.generate({ nodes: parsed.nodes, macros: parsed.macros, varies: parsed.varies, glideS: 0 }, VARIANT_SEED, VARIANT_COUNT).map((variant) =>
          variantPlan(recipe.id, SfxVariationGenerator.toText(variant))
        );

        return { recipe, variants };
      }),
    };

    if (process.env["UPDATE_PRESET_FIXTURE"] === "1" || !fs.existsSync(FIXTURE)) {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(expected)}\n`, "utf8");
    }

    const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as typeof expected;

    expect(fixture).toEqual(expected);
  });
});
