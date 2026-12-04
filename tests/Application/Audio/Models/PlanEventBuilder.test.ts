import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const QUARTER = 24_000;
const OVERLAP = 384;

function compile(clip: string, role = "keys"): { plan: RenderPlan; diagnostics: readonly string[] }
{
  const text = ["song tempo=120 key=C:major meter=4/4 seed=1 gen=1", "form A:1", "chords A: I", `track t sound=synth/e-piano role=${role}`, `t A ${clip} shape=flat`].join("\n");
  const score = ScoreParser.parse({ text });
  const performed = ExpansionEngine.expand(score);

  return {
    plan: RenderPlanCompiler.compile({ score, performed, dependencies: [] }).plan,
    diagnostics: performed.diagnostics.map((diagnostic) => diagnostic.message),
  };
}

function notes(plan: RenderPlan): Array<[number, number, unknown, boolean]>
{
  const ons = plan.events.filter((event): event is PlanEvent & { kind: { kind: "noteOn" } } => event.kind.kind === "noteOn");

  return ons.map((on) => {
    const off = plan.events.find((event) => event.kind.kind === "noteOff" && event.kind.id === on.kind.id);

    return [on.frame, off?.frame ?? -1, on.kind.articulation, on.kind.glide];
  });
}

describe("PlanEventBuilder", () => {
  it("shortens the gate by articulation and types it for the voices", () => {
    const { plan } = compile(`notes "C4:1/4:staccato C4:1/4:tenuto C4:1/4 C4:1/4:marcato"`);

    expect(notes(plan)).toEqual([
      [0, QUARTER * 0.45, "staccato", false],
      [QUARTER, QUARTER + QUARTER * 0.95, "tenuto", false],
      [2 * QUARTER, 3 * QUARTER, null, false],
      [3 * QUARTER, 3 * QUARTER + QUARTER * 0.75, "marcato", false],
    ]);
  });

  it("overlaps the note before a legato or glided note so the voice is still held", () => {
    const legato = compile(`notes "C4:1/4 E4:1/4:legato"`).plan;
    const glided = compile(`melody glide=true "1 3 . ."`).plan;

    expect(notes(legato)[0]).toEqual([0, QUARTER + OVERLAP, null, false]);
    expect(notes(legato)[1]?.[2]).toBe("legato");
    expect(notes(glided).map((note) => note[3])).toEqual([true, true]);
    expect(notes(glided)[0]?.[1]).toBe(QUARTER + OVERLAP);
  });

  it("releases a held note when its pitch starts again on the track, so no key sounds twice", () => {
    const { plan } = compile(`notes "C4@0:1/2 C4@1/4:1/4 E4@1/4:1/4"`);

    expect(notes(plan).map((note) => note.slice(0, 2))).toEqual([[0, QUARTER], [QUARTER, 2 * QUARTER], [QUARTER, 2 * QUARTER]]);
  });

  it("keeps a controller value of 0 (a sustain pedal release)", () => {
    const { plan } = compile(`chord "1 - - -"`);
    const pedal = plan.events.filter((event) => event.kind.kind === "control").map((event) => (event.kind.kind === "control" ? event.kind.value : -1));

    expect(pedal).toEqual([127, 0]);
  });

  it("plays unknown articulation names neutral and says so", () => {
    const { plan, diagnostics } = compile(`notes "C4:1/4:wobble"`);

    expect(notes(plan)[0]?.[2]).toBeNull();
    expect(diagnostics.some((message) => message.includes("Unknown articulation `wobble`"))).toBe(true);
  });

  it("shapes the velocity of accented and ghosted explicit notes", () => {
    const { plan } = compile(`notes "C4:1/4:accent C4:1/4:ghost C4:1/4"`);
    const velocities = plan.events.flatMap((event) => (event.kind.kind === "noteOn" ? [event.kind.velocity] : []));

    expect(velocities).toEqual([92, 36, 80]);
  });
});
