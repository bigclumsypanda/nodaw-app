import { describe, expect, it } from "vitest";

import { PlanHashing } from "@/Application/Audio/Models/PlanHashing";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function compiled(): RenderPlan
{
  const score = ScoreParser.parse({ text: EXAMPLE_SCORE });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;
}

function withFirstNoteOn(plan: RenderPlan, change: (kind: Extract<PlanEvent["kind"], { kind: "noteOn" }>) => PlanEvent["kind"]): RenderPlan
{
  const index = plan.events.findIndex((event) => event.kind.kind === "noteOn");
  const events = plan.events.map((event, at) => (at === index && event.kind.kind === "noteOn" ? { ...event, kind: change(event.kind) } : event));

  return { ...plan, events };
}

describe("PlanHashing", () => {
  it("changes the plan hash when only a note's articulation or glide changes", () => {
    const plan = compiled();
    const base = PlanHashing.planHash(plan);
    const legato = PlanHashing.planHash(withFirstNoteOn(plan, (kind) => ({ ...kind, articulation: "legato" })));
    const custom = PlanHashing.planHash(withFirstNoteOn(plan, (kind) => ({ ...kind, articulation: { custom: 3 } })));
    const glided = PlanHashing.planHash(withFirstNoteOn(plan, (kind) => ({ ...kind, glide: true })));

    expect(new Set([base, legato, custom, glided]).size).toBe(4);
  });
});
