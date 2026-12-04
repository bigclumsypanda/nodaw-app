import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const STRINGS = new ContentCatalog([contentPackFixture({
  id: "strings-pack",
  instruments: [{
    id: "strings-pack/violins",
    name: "Violins",
    path: "violins-sustain.sfz",
    roles: ["pad", "lead"],
    tags: ["strings"],
    description: "Violins.",
    gainDb: 20,
    articulations: {
      sustain: { path: "violins-sustain.sfz", gainDb: 20 },
      pizzicato: { path: "violins-pizzicato.sfz", gainDb: 14 },
      spiccato: { path: "violins-spiccato.sfz", gainDb: 16 },
      tremolo: { keyswitch: 24 },
      staccato: { cc: { controller: 32, value: 10 } },
      "palm-mute": { keyswitch: 25, cc: { controller: 70, value: 110 } },
      harmonic: { path: "violins-harmonic.sfz", gainDb: 20, cc: { controller: 32, value: 0 } },
    },
    defaultArticulation: "sustain",
  }],
})]);

function compile(lines: readonly string[], track = "track v sound=sfz/strings-pack/violins role=pad")
{
  const score = ScoreParser.parse({ text: ["song tempo=120 key=C:major meter=4/4 seed=1 gen=1 feel=off", "form A:1", track, ...lines].join("\n") });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: STRINGS, dependencies: [] });
}

function played(events: readonly PlanEvent[]): string[]
{
  return events.flatMap((event) => {
    if (event.kind.kind === "noteOn") {
      const articulation = event.kind.articulation;

      if (typeof articulation === "object" && articulation !== null) {
        return [`on:${event.kind.pitch}:${"custom" in articulation ? articulation.custom : `r${articulation.reversed.layer}@${articulation.reversed.alignFrames}`}`];
      }

      return [`on:${event.kind.pitch}:${String(articulation)}`];
    }

    return event.kind.kind === "control" && event.kind.controller !== 1 && event.kind.controller !== 11 ? [`cc${event.kind.controller}=${event.kind.value}`] : [];
  });
}

describe("SampledArticulationResolver", () => {
  it("loads only the layers a phrase uses and routes each note to its layer", () => {
    const compiled = compile([`v A notes "C4:1/4 D4:1/4:pizzicato E4:1/4:spiccato F4:1/4"`]);
    const track = compiled.plan.tracks[0];

    expect(track?.instrument.params).toEqual({
      path: "strings-pack/violins-sustain.sfz",
      layers: [{ path: "strings-pack/violins-pizzicato.sfz", gainDb: -6 }, { path: "strings-pack/violins-spiccato.sfz", gainDb: -4 }],
    });

    expect(played(compiled.plan.events)).toEqual(["on:60:0", "on:62:1", "on:64:2", "on:65:0"]);
    expect(compiled.warnings).toEqual([]);
  });

  it("plays the clip's articulation, then the track's, and lets a note's own technique win", () => {
    const compiled = compile([`v A notes articulation=spiccato "C4:1/2 D4:1/2:pizzicato"`], "track v sound=sfz/strings-pack/violins role=pad articulation=pizzicato");

    expect((compiled.plan.tracks[0]?.instrument.params as { path: string }).path).toBe("strings-pack/violins-spiccato.sfz");
    expect(played(compiled.plan.events)).toEqual(["on:60:0", "on:62:1"]);
  });

  it("plays a layer's own articulation, else its track's", () => {
    const own = compile([`v A notes "C4:1/1"`, `layer v-pizz of v level=1 articulation=pizzicato`, `v-pizz A notes "E4:1/1"`]);
    const inherited = compile([`v A notes "C4:1/1"`, `layer v-hi of v level=1`, `v-hi A notes "E4:1/1"`], "track v sound=sfz/strings-pack/violins role=pad articulation=spiccato");
    const path = (compiled: ReturnType<typeof compile>, index: number): string | undefined => (compiled.plan.tracks[index]?.instrument.params as { path?: string } | undefined)?.path;

    expect(own.plan.tracks.map((_, index) => path(own, index))).toEqual(["strings-pack/violins-sustain.sfz", "strings-pack/violins-pizzicato.sfz"]);
    expect(inherited.plan.tracks.map((_, index) => path(inherited, index))).toEqual(["strings-pack/violins-spiccato.sfz", "strings-pack/violins-spiccato.sfz"]);
  });

  it("plays a muted note on a recorded mute technique and bends a slide in when none is recorded", () => {
    const compiled = compile([`v A notes "C4:1/2:mute D4:1/2:slide"`]);
    const bends = compiled.plan.events.flatMap((event) => (event.kind.kind === "pitchBend" ? [event.kind.semitones] : []));

    expect(played(compiled.plan.events)).toEqual(["cc70=110", "on:25:0", "on:60:0", "on:62:0"]);
    expect(bends[0]).toBe(-2);
    expect(bends.at(-1)).toBe(0);
    expect(compiled.warnings).toEqual([]);
  });

  it("moves the level of the first layer used onto the track", () => {
    const sustain = compile([`v A notes "C4:1/1"`]).plan.tracks[0];
    const pizzicato = compile([`v A notes "C4:1/1:pizzicato"`]).plan.tracks[0];

    expect((sustain?.instrument.gainDb ?? 0) + (sustain?.gainDb ?? 0) - ((pizzicato?.instrument.gainDb ?? 0) + (pizzicato?.gainDb ?? 0))).toBeCloseTo(6);
  });

  it("switches keyswitch and controller articulations right before each note, once per chord", () => {
    const events = compile([`v A notes "C4+E4:1/2:tremolo G4:1/2:staccato"`]).plan.events;
    const keyswitch = events.find((event) => event.kind.kind === "noteOn" && event.kind.pitch === 24);
    const firstNote = events.find((event) => event.kind.kind === "noteOn" && event.kind.pitch === 60);

    expect(played(events)).toEqual(["on:24:0", "on:60:0", "on:64:0", "cc32=10", "on:67:0"]);
    expect(keyswitch?.frame).toBe(0);
    expect(firstNote?.frame).toBe(0);
    expect(events.filter((event) => event.kind.kind === "noteOff" && event.kind.pitch === 24)).toHaveLength(1);
  });

  it("sends the controller before the keyswitch of a combined switch, and a layer's own controller", () => {
    const compiled = compile([`v A notes "C4:1/2:palm-mute D4:1/2:harmonic"`]);

    expect(played(compiled.plan.events)).toEqual(["cc70=110", "on:25:0", "on:60:0", "cc32=0", "on:62:1"]);
    expect((compiled.plan.tracks[0]?.instrument.params as { layers: Array<{ path: string }> }).layers[0]?.path).toBe("strings-pack/violins-harmonic.sfz");
  });

  it("names an articulation the instrument lacks once, with the ones it has, and plays the default", () => {
    const compiled = compile([`v A notes "C4:1/4:dead-note D4:1/4:dead-note"`]);

    expect(played(compiled.plan.events)).toEqual(["on:60:0", "on:62:0"]);

    expect(compiled.warnings.map((warning) => warning.message)).toEqual([
      "track `v`: sound `sfz/strings-pack/violins` has no `dead-note` articulation (it has `sustain`, `pizzicato`, `spiccato`, `tremolo`, `staccato`, `palm-mute`, `harmonic`); those notes play another one.",
    ]);
  });

  it("reports a track articulation on a sound without articulations", () => {
    const compiled = compile([`v A notes "C4:1/1"`], "track v sound=synth/warm-pad role=pad articulation=pizzicato");

    expect(compiled.warnings.map((warning) => warning.reason)).toEqual(["unknown-articulation"]);
    expect(played(compiled.plan.events)).toEqual(["on:60:null"]);
  });

  it("plays reverse notes in a reversed layer of the instrument's own SFZ, their samples ending with the note", () => {
    const compiled = compile([`v A notes "C4:1/4 D4:1/4:reverse E4:1/4:pizzicato F4:1/4:reverse"`]);
    const params = compiled.plan.tracks[0]?.instrument.params as { path: string; layers: Array<{ path: string; reverse?: boolean }> };

    expect(params.path).toBe("strings-pack/violins-sustain.sfz");

    expect(params.layers).toEqual([
      expect.objectContaining({ path: "strings-pack/violins-sustain.sfz", reverse: true }),
      expect.not.objectContaining({ reverse: true }),
    ]);

    expect(played(compiled.plan.events).filter((entry) => entry.startsWith("on:"))).toEqual(["on:60:0", "on:62:r1@24000", "on:64:2", "on:65:r1@24000"]);
    expect(compiled.warnings.filter((warning) => warning.kind === "articulation")).toEqual([]);
  });

  it("ends a reversed triplet's sample with its written length, off the binary grid and through phrasing", () => {
    const compiled = compile([`v A notes "D4:1/6:reverse E4:1/6:reverse F4:1/6:reverse"`]);

    expect(played(compiled.plan.events).filter((entry) => entry.startsWith("on:"))).toEqual(["on:62:r1@16000", "on:64:r1@16000", "on:65:r1@16000"]);
  });

  it("reverses a whole track with articulation=reverse and warns for an instrument that is not sampled", () => {
    const sampled = compile([`v A notes "C4:1/2 E4:1/2"`], "track v sound=sfz/strings-pack/violins role=pad articulation=reverse");
    const synth = compile([`v A notes "C4:1/2 E4:1/2"`], "track v sound=synth/warm-pad role=pad articulation=reverse");

    expect(played(sampled.plan.events).filter((entry) => entry.startsWith("on:"))).toEqual(["on:60:r1@48000", "on:64:r1@48000"]);
    expect(synth.warnings.some((warning) => warning.message.includes("needs a sampled instrument"))).toBe(true);
  });
});
