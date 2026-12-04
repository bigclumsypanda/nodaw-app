import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const SCORE = `${EXAMPLE_SCORE}fx drums = eq 250:-3 | comp thr=-18 ratio=4
auto drums.level A 0 -> -6
drums A#2 @drums@A
`;

function seededService(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Duplicates");
  service.update(SongScores.with(service, SCORE), "seed", "test");

  return service;
}

async function call(service: ProjectFileService, name: string, input: Record<string, unknown>)
{
  const tool = AgentToolSetFactory.create({ projectFiles: service }).find((entry) => entry.name === name);

  if (tool === undefined) {
    throw new Error(`missing tool ${name}`);
  }

  return tool.handle(input, { contextKey: "test", isCurrent: () => true });
}

async function revision(service: ProjectFileService): Promise<string>
{
  const outcome = await call(service, "get_song", {});

  if (!outcome.ok) {
    throw new Error(outcome.error);
  }

  return (outcome.data as { revision: string }).revision;
}

describe("duplicate_tracks", () => {
  it("copies a track with its layers, clips, controls, mix, effects and automation in one Undo step", async () => {
    const service = seededService();
    const before = service.activeSong().score;

    const outcome = await call(service, "duplicate_tracks", { revision: await revision(service), tracks: [{ id: "drums" }, { id: "drums" }, { id: "bass", as: "bass-double" }] });

    expect(outcome.ok).toBe(true);

    const score = ScoreParser.parse({ text: service.activeSong().score });

    expect(score.diagnostics).toEqual([]);
    expect(score.tracks.map((track) => track.name)).toEqual(["pad", "bass", "bass-double", "drums", "drums-3", "drums-2", "lead"]);
    expect(score.layers.map((layer) => `${layer.name} of ${layer.parent}`)).toEqual(["drums/intense of drums", "drums-3/intense of drums-3", "drums-2/intense of drums-2"]);
    expect(score.clips.filter((clip) => clip.track === "drums-2").map((clip) => `${clip.section}${clip.refTarget === null ? "" : ` @${clip.refTarget}`}`)).toEqual(["A", "B @A", "A @drums-2@A"]);
    expect(score.macros.some((macro) => macro.track === "drums-2" && macro.name === "energy")).toBe(true);
    expect(score.mix.find((entry) => entry.track === "bass-double")?.params).toEqual({ level: 3, space: 0.1 });
    expect(score.effects.find((chain) => chain.target === "drums-3")?.slots.map((slot) => slot.kind)).toEqual(["eq", "comp"]);
    expect(score.automation.some((lane) => lane.track === "drums-2" && lane.target === "level")).toBe(true);

    service.undo();
    expect(service.activeSong().score).toBe(before);
  });

  it("refuses an unknown track or a name already taken and applies nothing", async () => {
    const service = seededService();
    const before = service.activeSong().score;

    const unknown = await call(service, "duplicate_tracks", { revision: await revision(service), tracks: [{ id: "bass" }, { id: "strings" }] });
    const taken = await call(service, "duplicate_tracks", { revision: await revision(service), tracks: [{ id: "bass", as: "lead" }] });

    expect(unknown.ok).toBe(false);
    expect(taken.ok).toBe(false);
    expect(service.activeSong().score).toBe(before);
  });
});
