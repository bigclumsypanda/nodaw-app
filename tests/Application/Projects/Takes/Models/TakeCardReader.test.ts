import { describe, expect, it } from "vitest";

import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { FakeMusicAnalysisPort } from "@test/Fakes/FakeMusicAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const TAKE = "c".repeat(64);
const METADATA = "d".repeat(64);

function setup(): { readonly port: FakeMusicAnalysisPort; readonly reader: TakeCardReader; readonly take: WorkspaceFile }
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const created = files.createProject("Takes");

  const added = WorkspaceFileEdits.add(created, [
    { name: "takeB.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: TAKE },
    { name: "takeB.json", mediaType: "application/json", sizeBytes: 100, sha256: METADATA },
  ], "2026-10-10T00:00:00Z");

  files.update(added.project, "add takes", "files");

  const port = new FakeMusicAnalysisPort();
  const metadata = new TextEncoder().encode(JSON.stringify({ bpm: 96, keyscale: "E minor", timesignature: "4" }));
  const reader = new TakeCardReader(new TakeAnalyses(files, port), files, { readWorkspaceFile: () => Promise.resolve(metadata) });
  const take = added.project.files.find((file) => file.sha256 === TAKE);

  if (take === undefined) {
    throw new Error("the take was not added");
  }

  return { port, reader, take };
}

describe("TakeCardReader", () => {
  it("reads an analyzed take as its card, then its sections' details, preferring the generator's metadata next to it", async () => {
    const { port, reader, take } = setup();
    const analysis = SyntheticTake.analysis({ tempo: 100, tonic: 0, mode: "major", sections: [{ bars: 8, chords: ["0:maj", "7:maj"], timbre: 10, loudness: -14, lyrics: "la la la" }] });

    port.requestStatus = { state: "ready" };

    port.analyses.set(
      TAKE,
      { ...analysis, version: 2, sha256: TAKE, sampleRate: 44_100, models: [], stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] } } as unknown as SongAnalysis,
    );

    const card = await reader.read(take, 1);
    const details = await reader.read(take, 2);

    expect(card.text).toContain("takeB.mp3 — audio take");
    expect(card.text).toContain("96 BPM");
    expect(card.text).toContain("metadata file next to the take");
    expect(card.parts).toBeGreaterThan(1);
    expect(details).toMatchObject({ part: 2, parts: card.parts });
    expect(details.text).toContain("Steps count from 1");
    expect(await reader.summary(take)).toContain("96 BPM · 4/4 · E minor · form ");
  });

  it("says how to get the pack when the take cannot be analyzed", async () => {
    const { port, reader, take } = setup();

    port.requestStatus = { state: "unavailable", message: "the music-analysis pack is not installed" };

    await expect(reader.read(take, 1)).rejects.toThrow("install the Music analysis pack on the Content page");
    expect(await reader.summary(take)).toBe("needs the Music analysis pack (Content page)");
  });
});
