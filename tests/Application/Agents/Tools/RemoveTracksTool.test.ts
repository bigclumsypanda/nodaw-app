import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Removal");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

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

describe("remove_tracks", () => {
  it("deletes tracks with their layers, clips, controls and mix in one Undo step", async () => {
    const service = seededService();
    const before = service.activeSong().score;

    const outcome = await call(service, "remove_tracks", {
      revision: await revision(service),
      tracks: [{ id: "drums" }, { id: "drums/intense" }, { id: "bass" }, { id: "bass" }],
    });

    expect(outcome.ok).toBe(true);

    const score = ScoreParser.parse({ text: service.activeSong().score });

    expect(score.tracks.map((track) => track.name)).toEqual(["pad", "lead"]);
    expect(score.layers).toEqual([]);
    expect(score.clips.some((clip) => clip.track === "drums" || clip.track === "bass")).toBe(false);
    expect(score.macros.some((macro) => macro.track === "drums")).toBe(false);
    expect(score.mix.some((entry) => entry.track === "bass")).toBe(false);

    service.undo();
    expect(service.activeSong().score).toBe(before);
  });

  it("clears a track's clips, or one section's, and keeps the track", async () => {
    const service = seededService();

    const section = await call(service, "remove_tracks", { revision: await revision(service), tracks: [{ id: "lead", clear: true, section: "B" }] });

    expect(section.ok).toBe(true);
    expect(ScoreParser.parse({ text: service.activeSong().score }).clips.filter((clip) => clip.track === "lead").map((clip) => clip.section)).toEqual(["A"]);

    const all = await call(service, "remove_tracks", { revision: await revision(service), tracks: [{ id: "lead", clear: true }] });
    const score = ScoreParser.parse({ text: service.activeSong().score });

    expect(all.ok).toBe(true);
    expect(score.clips.some((clip) => clip.track === "lead")).toBe(false);
    expect(score.tracks.some((track) => track.name === "lead")).toBe(true);
  });

  it("refuses unknown tracks and a section without clear, applying nothing", async () => {
    const service = seededService();
    const before = service.activeSong().score;
    const current = await revision(service);

    const unknown = await call(service, "remove_tracks", { revision: current, tracks: [{ id: "pad" }, { id: "ghost" }] });
    const sectionOnly = await call(service, "remove_tracks", { revision: current, tracks: [{ id: "pad", section: "A" }] });

    expect(unknown.ok ? "" : unknown.error).toContain("Unknown track `ghost`");
    expect(sectionOnly.ok ? "" : sectionOnly.error).toContain("needs clear: true");
    expect(service.activeSong().score).toBe(before);
  });

  it("points a bare track address in edit_track at remove_tracks", async () => {
    const service = seededService();
    const outcome = await call(service, "edit_track", { revision: await revision(service), edits: [{ address: "pad", remove: true }] });

    expect(outcome.ok ? "" : outcome.error).toContain("remove_tracks");
  });

  it("clears the whole song with an empty form", async () => {
    const service = seededService();
    const outcome = await call(service, "set_song", { revision: await revision(service), form: [], chords: [] });
    const score = ScoreParser.parse({ text: service.activeSong().score });

    expect(outcome.ok).toBe(true);
    expect(score.form).toEqual([]);
    expect(score.chords).toEqual([]);
  });
});
