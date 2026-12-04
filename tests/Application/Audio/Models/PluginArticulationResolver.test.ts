import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { ClapPluginParams } from "@/Application/Audio/Types/ClapPluginParams";
import type { PlanEvent } from "@/Application/Audio/Types/PlanEvent";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import { PLUGIN_SCORE, pluginSources, WARM_TONE } from "@test/PluginFixtures";

const MAP: PluginArticulationMap = {
  articulations: {
    sustain: { title: "Sustain", outputs: [{ type: "note", key: 24, velocity: 100, channel: 0, hold: false }] },
    "palm-mute": { title: "Palm Mute", outputs: [{ type: "note", key: 25, velocity: 90, channel: 0, hold: true }, { type: "cc", controller: 32, value: 7, channel: 0 }] },
    pizzicato: { title: "Pizz", outputs: [{ type: "program", program: 56, channel: 1 }, { type: "route", channel: 1 }] },
  },
  defaultName: "sustain",
  source: "manual",
};

function compile(notes: string, track = "", map: PluginArticulationMap = MAP)
{
  const text = PLUGIN_SCORE.replace('"c4:1/4 e4:1/4 g4:1/2"', `"${notes}"`).replace("role=lead", `role=lead${track}`).replace("lead A notes ", "lead A notes repeat=off ");
  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], plugins: pluginSources({ sounds: [{ ...WARM_TONE, articulations: map }] }) });
}

function lead(events: readonly PlanEvent[]): PlanEvent[]
{
  return events.filter((event) => event.kind.track === "lead");
}

describe("PluginArticulationResolver", () => {
  it("switches a plugin sound before each note by its map, with the default where a note names none", () => {
    const compiled = compile("d4:1/4 e4:1/4:palm-mute g4:1/2:pizzicato");
    const events = lead(compiled.plan.events).map((event) => ({ frame: event.frame, ...event.kind }));
    const notes = events.filter((event) => event.kind === "noteOn" && ![24, 25].includes(event.kind === "noteOn" ? event.pitch : 0));
    const [first, second, third] = notes;

    expect(compiled.warnings).toEqual([]);
    expect(events.filter((event) => event.kind === "noteOn" && event.pitch === 24)).toHaveLength(1);
    const held = events.find((event) => event.kind === "noteOn" && event.pitch === 25);
    const release = events.find((event) => event.kind === "noteOff" && event.pitch === 25);
    const secondOff = events.find((event) => event.kind === "noteOff" && second?.kind === "noteOn" && event.id === second.id);

    expect(held?.frame).toBeLessThan(second?.frame ?? 0);
    expect(release?.frame).toBe(secondOff?.frame);
    expect(events).toContainEqual(expect.objectContaining({ kind: "control", controller: 32, value: 7 }));
    expect(events).toContainEqual(expect.objectContaining({ kind: "midi", status: 0xc1, data1: 56, data2: 0 }));
    expect(third).toMatchObject({ kind: "noteOn", articulation: { custom: 2 } });
    expect(first).toMatchObject({ kind: "noteOn", articulation: { custom: 0 } });
    expect((compiled.plan.tracks.find((track) => track.id === "lead")?.instrument.params as ClapPluginParams).noteChannels).toEqual([0, 0, 1]);
  });

  it("keeps a legato line overlapping and its held keyswitch down until the line ends", () => {
    const legato: PluginArticulationMap = {
      articulations: {
        sustain: { title: "Sustain", outputs: [{ type: "note", key: 24, velocity: 100, channel: 0, hold: false }] },
        legato: { title: "Legato", outputs: [{ type: "note", key: 26, velocity: 100, channel: 0, hold: true }] },
      },
      defaultName: "sustain",
      source: "manual",
    };

    const events = lead(compile("d4:1/4:legato e4:1/4:legato f4:1/4:legato", "", legato).plan.events).map((event) => ({ frame: event.frame, ...event.kind }));
    const notes = events.filter((event) => event.kind === "noteOn" && event.pitch !== 26);
    const offOf = (id: number | undefined): number | undefined => events.find((event) => event.kind === "noteOff" && event.id === id)?.frame;
    const ids = notes.map((note) => (note.kind === "noteOn" ? note.id : undefined));

    expect(offOf(ids[0])).toBeGreaterThan(notes[1]?.frame ?? Infinity);
    expect(offOf(ids[1])).toBeGreaterThan(notes[2]?.frame ?? Infinity);
    expect(events.filter((event) => event.kind === "noteOn" && event.pitch === 26)).toHaveLength(1);
    expect(events.find((event) => event.kind === "noteOff" && event.pitch === 26)?.frame).toBe(offOf(ids[2]));
  });

  it("names the articulations a sound maps when a track asks for another", () => {
    const compiled = compile("d4:1/4 e4:1/4", " articulation=tremolo");

    expect(compiled.warnings).toHaveLength(1);
    expect(compiled.warnings[0]).toMatchObject({ kind: "articulation", reason: "unknown-articulation", requested: "tremolo", resolved: "sustain" });
    expect(compiled.warnings[0]?.message).toContain("`sustain`, `palm-mute`, `pizzicato`");
  });
});
