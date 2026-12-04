import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const KIT = new ContentCatalog([contentPackFixture({
  id: "kit-pack",
  instruments: [{
    id: "kit-pack/kit",
    name: "Test kit",
    path: "kit.sfz",
    roles: ["drums"],
    tags: ["kit"],
    description: "Kick, snare, hats; no cymbals.",
    gainDb: 0,
    drumMap: { k: { notes: [36] }, s: { notes: [38] }, h: { notes: [46], cc: { 4: 16 } }, o: { notes: [46], cc: { 4: 112 } }, r: { notes: [51] } },
  }],
})]);

function compile(clip: string, sound = "sfz/kit-pack/kit", role = "drums")
{
  const score = ScoreParser.parse({ text: ["song tempo=120 key=C:major meter=4/4 seed=1 gen=1 feel=off", "form A:1", `track d sound=${sound} role=${role}`, `d A ${clip}`].join("\n") });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: KIT, dependencies: [] });
}

function onsets(events: readonly PlanEvent[]): Array<string>
{
  return events.flatMap((event) => {
    if (event.kind.kind === "noteOn") {
      return [`on:${event.kind.pitch}`];
    }

    return event.kind.kind === "control" ? [`cc${event.kind.controller}=${event.kind.value}`] : [];
  });
}

describe("DrumKitResolver", () => {
  it("plays a missing lane's nearest substitute and names it once per track", () => {
    const compiled = compile(`"c . c . k . s ."`);

    expect(onsets(compiled.plan.events)).toContain("on:51");
    expect(compiled.warnings.map((warning) => warning.message)).toEqual(["track `d`: kit `sfz/kit-pack/kit` has no `c` lane; playing `r` instead."]);
  });

  it("names a lane with no substitute and leaves it silent instead of guessing", () => {
    const compiled = compile(`"t1 . k ."`);

    expect(onsets(compiled.plan.events)).toEqual(["on:36"]);
    expect(compiled.warnings[0]?.message).toBe("track `d`: kit `sfz/kit-pack/kit` has no `t1` lane; those hits are silent.");
  });

  it("sends the kit's controller value right before each hit", () => {
    expect(onsets(compile(`"h . o ."`).plan.events)).toEqual(["cc4=16", "on:46", "cc4=112", "on:46"]);
  });

  it("reads explicit notes on a kit as General MIDI and plays ghost notes as the snare", () => {
    const explicit = compile(`notes "C2:1/4:v90 D2:1/4:v90 B1:1/4:v90 B3:1/4:v90"`);
    const ghosts = compile(`"s:ghost . . ."`);

    expect(onsets(explicit.plan.events)).toEqual(["on:36", "on:38", "on:36", "on:51"]);
    expect(explicit.warnings).toEqual([]);
    expect(onsets(ghosts.plan.events)).toEqual(["on:38"]);
    expect(ghosts.warnings).toEqual([]);
  });

  it("leaves a melodic part on a kit as written and says so once", () => {
    const compiled = compile(`notes "C2:1/4:v90 E2:1/4:v90 C#3:1/4:v90"`, "sfz/kit-pack/kit", "keys");

    expect(onsets(compiled.plan.events)).toEqual(["on:36", "on:40", "on:49"]);
    expect(compiled.warnings.map((warning) => warning.reason)).toEqual(["kit-on-melodic-part"]);
  });

  it("names an explicit drum note outside the lane table instead of dropping it silently", () => {
    const compiled = compile(`notes "C2:1/4:v90 F#6:1/4:v90"`);

    expect(onsets(compiled.plan.events)).toEqual(["on:36", "on:90"]);
    expect(compiled.warnings.map((warning) => warning.message)).toEqual(["track `d`: note 90 is no drum lane; kit `sfz/kit-pack/kit` plays it as written and may stay silent."]);
  });

  it("leaves sounds without a drum map on their General MIDI notes", () => {
    const compiled = compile(`"c . s:rim ."`, "synth/warm-pad");

    expect(onsets(compiled.plan.events)).toEqual(["on:49", "on:40"]);
    expect(compiled.warnings).toEqual([]);
  });
});
