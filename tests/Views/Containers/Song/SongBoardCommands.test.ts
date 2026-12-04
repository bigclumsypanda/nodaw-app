import { describe, expect, it } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SongBoardCommands } from "@/Views/Models/Song/Models/SongBoardCommands";
import { SongBoardModel } from "@/Views/Models/Song/Models/SongBoardModel";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seeded(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Board commands");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

function trackNames(service: ProjectFileService): readonly string[]
{
  return ScoreParser.parse({ text: service.activeSong().score }).tracks.map((track) => track.name);
}

describe("SongBoardCommands", () => {
  it("reorders a form entry and Undo restores the original form", () => {
    const service = seeded();
    const before = service.activeSong().score;
    const outcome = service.applyScoreTransaction(SongBoardCommands.moveFormEntry(2, 4), { source: "user" });

    expect(outcome.ok).toBe(true);
    expect(service.activeSong().score).toContain("form intro:4 A:8 A:8 B/calm:8 B:8 outro:4");

    service.undo();
    expect(service.activeSong().score).toBe(before);
  });

  it("reorders tracks and Undo restores the order", () => {
    const service = seeded();
    const before = service.activeSong().score;

    expect(trackNames(service)).toEqual(["pad", "bass", "drums", "lead"]);

    const outcome = service.applyScoreTransaction(SongBoardCommands.moveTrack(0, 2), { source: "user" });

    expect(outcome.ok).toBe(true);
    expect(trackNames(service)).toEqual(["bass", "drums", "pad", "lead"]);

    service.undo();
    expect(trackNames(service)).toEqual(["pad", "bass", "drums", "lead"]);
    expect(service.activeSong().score).toBe(before);
  });

  it("duplicates and removes occurrences", () => {
    const service = seeded();
    const parsed = ScoreParser.parse({ text: service.activeSong().score });
    const column = SongBoardModel.build(parsed, null).columns[1];

    expect(column).toBeDefined();

    if (column === undefined) {
      return;
    }

    expect(service.applyScoreTransaction(SongBoardCommands.duplicateFormEntry(column), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).toContain("form intro:4 A:8 A:8 B:8 A:8 B/calm:8 outro:4");

    expect(service.applyScoreTransaction(SongBoardCommands.removeFormEntry(0), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).toContain("form A:8 A:8 B:8 A:8 B/calm:8 outro:4");
  });

  it("keeps a variant for one occurrence and adds a unique layer", () => {
    const service = seeded();
    const parsed = ScoreParser.parse({ text: service.activeSong().score });

    expect(service.applyScoreTransaction(SongBoardCommands.setFormEntryVariant(5, "short"), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).toContain("outro/short:4");

    expect(service.applyScoreTransaction(SongBoardCommands.addLayer("bass", parsed.layers), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).toContain("layer bass-layer of bass level=1");

    const next = ScoreParser.parse({ text: service.activeSong().score });

    expect(service.applyScoreTransaction(SongBoardCommands.addLayer("bass", next.layers), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).toContain("layer bass-layer2 of bass level=1");

    expect(service.applyScoreTransaction(SongBoardCommands.removeLayer("drums/intense"), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).not.toContain("layer drums/intense");
  });

  it("writes a mix level without dropping the other mix parameters", () => {
    const service = seeded();

    expect(service.applyScoreTransaction(SongBoardCommands.setTrackLevel("bass", -2.5), { source: "user" }).ok).toBe(true);
    expect(service.activeSong().score).toContain("bass level=-2.5 space=0.1");
  });

  it("moves a dragged role group as the fewest track moves in one batch", () => {
    const current = ["drums", "bass", "gtr-l", "gtr-r", "lead"];
    const order = ["drums", "gtr-l", "gtr-r", "bass", "lead"];
    const commands = SongBoardCommands.reorderTracks(current, order);
    const working = [...current];

    for (const command of commands) {
      if (command.kind === "moveTrack") {
        const [moved] = working.splice(command.from, 1);

        working.splice(command.to, 0, moved ?? "");
      }
    }

    expect(working).toEqual(order);
    expect(commands).toHaveLength(2);
    expect(SongBoardCommands.reorderTracks(current, current)).toEqual([]);
  });
});
