import { describe, expect, it } from "vitest";

import { ReadProjectFileTool } from "@/Application/Agents/Tools/Files/ReadProjectFileTool";
import { ToolResultContentBuilder } from "@/Application/Agents/Tools/ToolResultContentBuilder";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import { WorkspaceFileReader } from "@/Application/Projects/Workspace/Models/WorkspaceFileReader";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { FakeMusicAnalysisPort } from "@test/Fakes/FakeMusicAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 128, 0, 0, 1, 224, 8, 2, 0, 0, 0]);
const LONG = "Verse about the sea.\n".repeat(1500);
const BLOBS = new Map<string, Uint8Array>([["a".repeat(64), new TextEncoder().encode("# Brief\nWarm pads, 90 BPM.")], ["b".repeat(64), PNG], ["c".repeat(64), new TextEncoder().encode(LONG)]]);

function project(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Files");

  const added = WorkspaceFileEdits.add(service.get(), [
    { name: "brief.md", mediaType: "text/markdown", sizeBytes: 26, sha256: "a".repeat(64) },
    { name: "cover.png", mediaType: "image/png", sizeBytes: PNG.length, sha256: "b".repeat(64) },
    { name: "lyrics.txt", mediaType: "text/plain", sizeBytes: LONG.length, sha256: "c".repeat(64) },
  ], "2026-10-10T00:00:00Z");

  service.update(added.project, "files", "test");

  return service;
}

const reader = new WorkspaceFileReader({ readWorkspaceFile: (sha256) => (BLOBS.has(sha256) ? Promise.resolve(BLOBS.get(sha256) ?? new Uint8Array()) : Promise.reject(new Error("missing"))) }, {
  decoder: { decode: () => Promise.resolve({ width: 640, height: 480, thumbnailDataUrl: null, modelDataUrl: "data:image/jpeg;base64,bW9kZWw=" }) },
});

const context = { contextKey: "test", isCurrent: () => true };

describe("read_project_file", () => {
  const tool = ReadProjectFileTool.bind({ projectFiles: project(), workspaceFiles: reader });

  it("returns a document as text and a long one part by part", async () => {
    const brief = await tool.handle({ name: "brief.md" }, context);
    const second = await tool.handle({ name: "f3", part: 2 }, context);

    expect(brief).toMatchObject({ ok: true, summary: "Document brief.md, part 1 of 1.", data: { text: "# Brief\nWarm pads, 90 BPM.", parts: 1 } });
    expect(second.ok && second.summary).toMatch(/^Document lyrics\.txt, part 2 of 2\./u);
  });

  it("returns a picture as an image the model sees", async () => {
    const cover = await tool.handle({ name: "COVER.PNG" }, context);

    expect(cover.ok).toBe(true);

    if (cover.ok) {
      expect(cover.summary).toBe("Picture cover.png (640×480).");
      expect(ToolResultContentBuilder.build(cover).at(-1)).toEqual({ type: "image", mimeType: "image/jpeg", data: "bW9kZWw=" });
    }
  });

  it("names the project's files when asked for one it does not hold", async () => {
    const missing = await tool.handle({ name: "moodboard.png" }, context);

    expect(missing).toEqual({ ok: false, error: "No file 'moodboard.png' in the project. Files: brief.md, cover.png, lyrics.txt." });
  });

  it("waits for an audio take's analysis and stops waiting with the turn", async () => {
    const files = project();
    const added = WorkspaceFileEdits.add(files.get(), [{ name: "take.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: "e".repeat(64) }], "2026-10-10T00:00:00Z");

    files.update(added.project, "files", "test");

    const port = new FakeMusicAnalysisPort();
    const blobs = { readWorkspaceFile: () => Promise.reject(new Error("missing")) };
    const takes = new TakeCardReader(new TakeAnalyses(files, port), files, blobs);
    const audio = ReadProjectFileTool.bind({ projectFiles: files, workspaceFiles: new WorkspaceFileReader(blobs, { takes }) });
    const turn = new AbortController();
    const reading = audio.handle({ name: "take.mp3" }, { ...context, signal: turn.signal });

    await Promise.resolve();
    turn.abort(new Error("turn stopped"));

    expect(await reading).toEqual({ ok: false, error: "turn stopped" });
    expect(port.requested).toEqual(["e".repeat(64)]);
  });
});
