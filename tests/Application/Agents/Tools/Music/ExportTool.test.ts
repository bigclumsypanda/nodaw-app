import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { RenderExportResult } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { FakeAnalysisPort } from "@test/Fakes/FakeAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

const AUDIO: RenderExportResult = {
  format: "ogg",
  mimeType: "audio/ogg",
  dataBase64: "T2dnUw==",
  bytes: 4,
  frames: 48_000,
  integratedLufs: -14,
  truePeakDb: -1,
  steadyState: true,
  policy: "steady-state",
};

describe("export (MCP)", () => {
  it("returns no audio when another project opens while it renders", async () => {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Export");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

    const port = new FakeAnalysisPort();

    port.renderExport = () => {
      service.createProject("Other");

      return Promise.resolve(AUDIO);
    };

    const tool = AgentToolSetFactory.createForMcp({ projectFiles: service, analysis: port }).find((entry) => entry.name === "export");
    const result = await tool?.handle({ section: "A" }, { contextKey: "test", isCurrent: () => true });

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("project or its active song changed") as unknown });
  });
});
