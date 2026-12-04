import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

describe("get_song and the live playback load", () => {
  it("names the playing tracks that take a large share of the audio budget", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    let load = new Map([["pad", 22.4], ["bass", 3]]);

    service.createProject("Load");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

    const getSong = AgentToolSetFactory.create({ projectFiles: service, trackLoad: () => load }).find((tool) => tool.name === "get_song")!;
    const busy = await getSong.handle({}, { contextKey: "test", isCurrent: () => true });

    expect(busy.ok ? busy.summary : "").toContain("Heavy for playback: pad 22 % of the audio budget.");
    expect(busy.ok ? busy.data : null).toMatchObject({ heavyTracks: [{ track: "pad", percent: 22 }] });

    load = new Map();

    const stopped = await getSong.handle({}, { contextKey: "test", isCurrent: () => true });

    expect(stopped.ok ? stopped.summary : "").not.toContain("Heavy");
  });
});
