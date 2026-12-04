import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

describe("AgentRevisionChain", () => {
  it("lets parallel calls of one turn build on each other across the user's fader moves, and refuses a read the user's edit made stale", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Chain");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

    const tools = AgentToolSetFactory.create({ projectFiles: service });
    const setMix = tools.find((tool) => tool.name === "set_mix");
    const context = { contextKey: "test", isCurrent: () => true };
    const read = service.scores.revision;

    const first = await setMix?.handle({ revision: read, mix: [{ track: "pad", params: { level: -3 } }] }, context);
    const second = await setMix?.handle({ revision: read, mix: [{ track: "bass", params: { level: -2 } }] }, context);

    expect([first?.ok, second?.ok]).toEqual([true, true]);
    expect(service.activeSong().score).toMatch(/pad level=-3/u);
    expect(service.activeSong().score).toMatch(/bass level=-2/u);

    expect(service.applyScoreTransaction([{ kind: "setMix", track: "drums", params: { level: -6 } }]).ok).toBe(true);

    const third = await setMix?.handle({ revision: read, mix: [{ track: "lead", params: { level: -1 } }] }, context);

    expect(third?.ok).toBe(true);
    expect(service.activeSong().score).toMatch(/drums level=-6/u);

    expect(service.applyScoreTransaction([{ kind: "setChords", section: "A", variant: null, symbols: ["i7", "V7"] }]).ok).toBe(true);

    const fourth = await setMix?.handle({ revision: read, mix: [{ track: "pad", params: { level: -1 } }] }, context);

    expect(fourth?.ok === false && fourth.conflict).toBe(true);
  });
});
