import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { NoDawToolExecutorFactory } from "@/Application/Agents/Tools/NoDawToolExecutorFactory";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

describe("mutations without a revision", () => {
  it("apply to the current score, while a stale revision is still refused", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Revisions");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

    const events: NoDawAgentEvent[] = [];

    const executor = NoDawToolExecutorFactory.create(AgentToolSetFactory.create({ projectFiles: service }), {
      contextKey: "test",
      isCurrent: () => true,
      getStepNumber: () => 1,
      scoreRevision: () => service.scores.revision,
      emit: (event) => events.push(event),
      createBase: () => ({ agentId: "test", mode: "music-assistant", contextKey: "test", turnId: "t1" }),
    });

    expect(await executor.execute("remove_tracks", { tracks: [{ id: "lead", clear: true }] }, "c1")).toMatchObject({ ok: true });

    const read = service.scores.revision;

    service.update(SongScores.with(service, EXAMPLE_SCORE), "user edit", "test");

    expect(await executor.execute("remove_tracks", { revision: read, tracks: [{ id: "bass" }] }, "c2")).toMatchObject({ ok: false });
    const changed = events.find((event) => event.type === "project-revision-changed");

    expect(changed?.type === "project-revision-changed" ? changed.operationId : null).toMatch(/^op-[0-9a-f]{8}$/u);
  });
});
