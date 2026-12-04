import { describe, expect, it } from "vitest";

import { MusicToolContext } from "@/Application/Agents/Models/MusicToolContext";
import { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { FakeAnalysisPort } from "@test/Fakes/FakeAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { stemMetricsFixture } from "@test/Fakes/StemMetricsFixture";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

describe("MusicToolContext.mixedCompilation", () => {
  it("waits for every stage, so listen and export hear the finished master", async () => {
    const projectFiles = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const analysis = new FakeAnalysisPort();

    analysis.stemMetrics = () => stemMetricsFixture(-18);
    projectFiles.createProject("Mixed");
    projectFiles.update(SongScores.with(projectFiles, EXAMPLE_SCORE), "seed", "test");

    const context = new MusicToolContext({ projectFiles, analysis, stems: new StemMeasurementStore(analysis) });
    const compilation = await context.mixedCompilation();

    expect(compilation.ok && compilation.automix.master.state).toBe("measured");
    expect(compilation.ok && compilation.automix.pending).toEqual([]);
    expect(analysis.stemRequests.map((batch) => batch[0]?.identity)).toEqual(expect.arrayContaining(["#premaster", "#master"]));
  });
});
