import { describe, expect, it } from "vitest";

import { ListenAnalysisCache } from "@/Application/Agents/Models/ListenAnalysisCache";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { FakeAnalysisPort } from "@test/Fakes/FakeAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function listenTool(port: FakeAnalysisPort)
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Listen cache");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  const tool = AgentToolSetFactory.create({ projectFiles: service, analysis: port }).find((entry) => entry.name === "listen");

  if (tool === undefined) {
    throw new Error("missing listen");
  }

  return tool;
}

describe("listen analysis", () => {
  it("answers a repeated listen of the same plan and range from the cache, a different range natively", async () => {
    const port = new FakeAnalysisPort();
    const tool = listenTool(port);
    const handler = { contextKey: "test", isCurrent: () => true };

    await tool.handle({ section: "A" }, handler);
    await tool.handle({ section: "A" }, handler);
    expect(port.listenRequests).toHaveLength(1);

    await tool.handle({ section: "B" }, handler);
    expect(port.listenRequests).toHaveLength(2);
  });

  it("publishes nothing for a stopped turn and passes the signal to the native analysis", async () => {
    const port = new FakeAnalysisPort();
    const tool = listenTool(port);
    const abort = new AbortController();

    port.onListen = () => abort.abort();

    const outcome = await tool.handle({ section: "A" }, { contextKey: "test", isCurrent: () => true, signal: abort.signal });

    expect(outcome).toEqual({ ok: false, error: "listen canceled" });
    expect(port.listenSignals[0]).toBe(abort.signal);

    port.onListen = null;
    await tool.handle({ section: "A" }, { contextKey: "test", isCurrent: () => true });
    expect(port.listenRequests).toHaveLength(2);
  });

  it("keys described listens by the perception model, so a new or removed pack is never served an old score", () => {
    const request = { plan: {}, fromFrame: 0, toFrame: 48_000, describe: ["warm"] };
    const plain = { plan: {}, fromFrame: 0, toFrame: 48_000 };

    expect(ListenAnalysisCache.key(request, { planHash: "p", perceptionModel: "a" })).not.toBe(ListenAnalysisCache.key(request, { planHash: "p", perceptionModel: "b" }));
    expect(ListenAnalysisCache.key(plain, { planHash: "p", perceptionModel: "a" })).toBe(ListenAnalysisCache.key(plain, { planHash: "p", perceptionModel: null }));
  });

  it("returns nothing when another song opens while the analysis renders", async () => {
    const port = new FakeAnalysisPort();
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Song switch");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");
    port.onListen = () => service.songs.create("Other", EXAMPLE_SCORE);

    const tool = AgentToolSetFactory.createForMcp({ projectFiles: service, analysis: port }).find((entry) => entry.name === "listen");
    const result = await tool?.handle({ section: "A" }, { contextKey: "test", isCurrent: () => true });

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("active song changed") as unknown });
  });
});
