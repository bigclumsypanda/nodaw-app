import { describe, expect, it } from "vitest";

import { ToolIoSanitizer } from "@/Application/Agents/Tools/ToolIoSanitizer";
import type { NoDawAgentEvent } from "@/Application/Agents/Types/NoDawAgentEvent";
import type { ChatAssistantMessage } from "@/Application/Chat/Interfaces/ChatAssistantMessage";
import type { ChatToolActivity } from "@/Application/Chat/Interfaces/ChatToolActivity";
import type { ChatToolImagePreview } from "@/Application/Chat/Interfaces/ChatToolImagePreview";
import { ChatToolRowCodec } from "@/Application/Chat/Persistence/ChatToolRowCodec";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { fakeMusicToolPipeline } from "@test/Fakes/FakeMusicToolPipeline";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function activityFromEvents(events: readonly NoDawAgentEvent[], preview: ChatToolImagePreview): ChatToolActivity
{
  const requested = events.find((event) => event.type === "tool-requested");
  const result = events.find((event) => event.type === "tool-result");

  return {
    toolCallId: "call-listen",
    toolName: "listen",
    kind: "read",
    status: "succeeded",
    input: requested?.type === "tool-requested" ? requested.input ?? null : null,
    output: result?.type === "tool-result" ? result.output ?? null : null,
    summary: result?.type === "tool-result" ? result.summary ?? null : null,
    detail: null,
    revision: null,
    operationId: null,
    durationMs: 0,
    affectedIds: [],
    preview,
  };
}

function messageFor(activity: ChatToolActivity): ChatAssistantMessage
{
  return {
    id: "message-1",
    role: "assistant",
    text: "",
    reasoning: "",
    blocks: [{ type: "tool", id: "block-1", toolCallId: activity.toolCallId }],
    status: "complete",
    truncated: false,
    runId: "run-1",
    documentId: "project-1",
    chatId: "chat-1",
    profileId: "profile-1",
    modelId: "model-1",
    tools: [activity],
    error: null,
    committedOperationIds: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("ToolIoSanitizer image previews", () => {
  it("keeps a bounded render_layer PNG for the visual chat transcript", () => {
    expect(ToolIoSanitizer.imagePreviewFromToolData("analyze_preview", {
      subject: "hero",
      image: { mediaType: "image/png", dataBase64: "iVBORw0KGgo=", width: 320, height: 180 },
    })).toEqual({
      mediaType: "image/png",
      dataBase64: "iVBORw0KGgo=",
      width: 320,
      height: 180,
      subject: "hero",
    });
  });

  it("rejects previews from other tools and malformed image payloads", () => {
    const data = {
      subject: "hero",
      image: { mediaType: "image/png", dataBase64: "not a data url!", width: 320, height: 180 },
    };

    expect(ToolIoSanitizer.imagePreviewFromToolData("read_document", data)).toBeUndefined();
    expect(ToolIoSanitizer.imagePreviewFromToolData("analyze_preview", data)).toBeUndefined();
  });

  it("reports the fitted logical size in the preview", () => {
    expect(ToolIoSanitizer.imagePreviewFromToolData("analyze_preview", {
      subject: "hero",
      requestedDimensions: { width: 512, height: 240 },
      image: { mediaType: "image/png", dataBase64: "iVBORw0KGgo=", width: 768, height: 480 },
    })).toMatchObject({ width: 512, height: 240, subject: "hero" });
  });

  it("falls back to the image size without reported logical dimensions", () => {
    expect(ToolIoSanitizer.imagePreviewFromToolData("analyze_preview", {
      subject: "hero",
      requestedDimensions: { width: 0, height: -5 },
      image: { mediaType: "image/png", dataBase64: "iVBORw0KGgo=", width: 320, height: 180 },
    })).toMatchObject({ width: 320, height: 180 });
  });
});

describe("ToolIoSanitizer compact payloads", () => {
  it("omits sensitive fields and their names from transcript output", () => {
    expect(ToolIoSanitizer.compactToolPayload({
      name: "Cat style",
      image: { mediaType: "image/png", dataBase64: "iVBORw0KGgo=" },
      authorization: "Bearer secret",
    })).toBe('{"name":"Cat style","image":{"mediaType":"image/png"}}');
  });

  it("keeps the nested scalars the music cards read", () => {
    expect(ToolIoSanitizer.compactToolPayload({
      mix: [{ track: "pad", params: { level: -6 } }],
    })).toBe('{"mix":[{"track":"pad","params":{"level":-6}}]}');
  });
});

describe("ToolIoSanitizer listen preview pipeline", () => {
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP8z8Dwn4EIwDiqEAAyIQb9wJ0l4QAAAABJRU5ErkJggg==";

  function analysisPort(): AnalysisPort
  {
    return {
      listenAnalysis: (request) =>
        Promise.resolve({
          method: "analysis-v1",
          frames: request.toFrame - request.fromFrame,
          spectrogramPngBase64: PNG,
          spectrogramWidth: 1_024,
          spectrogramHeight: 256,
          waveform: new Array(1_024).fill(0.2),
          metrics: { loudness: { nonFinite: 0, truePeakDb: -2, integratedLufs: -14 }, bands: { lowDb: -30, midDb: -28, highDb: -34 }, transients: [] },
        }),
      analyzeStems: () => Promise.reject(new Error("no stem analysis")),
      cancelStems: () => Promise.resolve(),
      cachedStems: () => Promise.resolve([]),
      pickReference: () => Promise.resolve(null),
      measureReference: () => Promise.reject(new Error("no reference")),
      renderInternalImage: () => Promise.resolve({ pngBase64: PNG, width: 1_024, height: 384 }),
      exportSong: () => Promise.resolve(null),
      renderSong: () => Promise.reject(new Error("rendering is not available here")),
      pickExportFolder: () => Promise.resolve(null),
      exportSongs: () => Promise.reject(new Error("songs export is not available here")),
      cancelExportSongs: () => Promise.resolve(),
      listenForSongsExportProgress: () => Promise.resolve(() => undefined),
      listenForExportProgress: () => Promise.resolve(() => undefined),
      exportLoop: () => Promise.resolve(null),
      exportStems: () => Promise.resolve(null),
      exportMidi: () => Promise.resolve(null),
      renderExport: () =>
        Promise.resolve({ format: "ogg", mimeType: "audio/ogg", dataBase64: "", bytes: 0, frames: 0, integratedLufs: null, truePeakDb: null, steadyState: true, policy: "steady-state" }),
      exportGame: () => Promise.resolve(null),
      collectProject: () => Promise.resolve(null),
      exportDawproject: () => Promise.resolve(null),
      exportReaper: () => Promise.resolve(null),
      exportSfxVariants: () => Promise.resolve(null),
      sfxMetrics: () => Promise.resolve([]),
    };
  }

  function seededService(): ProjectFileService
  {
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    service.createProject("Listen preview");
    service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

    return service;
  }

  it("stores the real 1024×384 strip preview from the real listen tool", async () => {
    const { executor, events } = fakeMusicToolPipeline(seededService(), analysisPort());
    const outcome = await executor.execute("listen", { section: "intro" }, "call-listen");

    expect(outcome.ok).toBe(true);

    const result = events.find((event) => event.type === "tool-result");
    const preview = result?.type === "tool-result" ? result.preview : undefined;

    expect(preview).toMatchObject({ mediaType: "image/png", width: 1_024, height: 384 });
    expect(preview?.subject).toContain("listen");

    if (preview === undefined) {
      throw new Error("expected the listen tool result to carry a preview");
    }

    const activity = activityFromEvents(events, preview);
    const [row] = ChatToolRowCodec.toEventInputs(messageFor(activity));
    const persisted = ChatToolRowCodec.parse(row?.args ?? null, row?.result ?? null);

    expect(persisted?.preview).toMatchObject({ width: 1_024, height: 384 });
    expect(persisted?.preview?.subject).toContain("listen");
    expect(ChatToolRowCodec.toActivity(persisted!).preview?.dataBase64).toBe(PNG);

    const parsedOutput = persisted?.output === null || persisted?.output === undefined ? null : JSON.parse(persisted.output) as unknown;

    expect(Array.isArray((parsedOutput as { readonly findings?: unknown } | null)?.findings)).toBe(true);
  });
});
