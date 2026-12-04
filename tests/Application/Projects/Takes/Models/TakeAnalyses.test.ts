import { describe, expect, it } from "vitest";

import type { MusicAnalysisProgress, MusicAnalysisStatus } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { FakeMusicAnalysisPort } from "@test/Fakes/FakeMusicAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const TAKE = "a".repeat(64);
const NOTES = "b".repeat(64);

function setup(): { readonly port: FakeMusicAnalysisPort; readonly takes: TakeAnalyses; readonly files: ProjectFileService; readonly storage: InMemoryProjectFilePort }
{
  const storage = new InMemoryProjectFilePort();
  const files = new ProjectFileService(storage, new InMemoryProjectRecoveryPort());
  const created = files.createProject("Takes");

  const added = WorkspaceFileEdits.add(created, [
    { name: "takeA.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: TAKE },
    { name: "notes.md", mediaType: "text/markdown", sizeBytes: 10, sha256: NOTES },
  ], "2026-10-10T00:00:00Z");

  files.update(added.project, "add takes", "files");

  const port = new FakeMusicAnalysisPort();

  return { port, takes: new TakeAnalyses(files, port), files, storage };
}

function progress(stage: string, job: MusicAnalysisProgress["job"] = "analysis"): MusicAnalysisProgress
{
  return { sha256: TAKE, job, stage, fraction: 0.5, etaSeconds: 3 };
}

describe("TakeAnalyses", () => {
  it("accepts a pending request after an ordinary project edit", async () => {
    const { port, takes, files } = setup();
    let answer: (status: MusicAnalysisStatus) => void = () => undefined;

    port.requestMusicAnalysis = () =>
      new Promise((resolve) => {
        answer = resolve;
      });

    const stop = takes.start();

    files.update({ ...files.get(), name: "Renamed" }, "rename", "project");
    answer({ state: "ready" });
    await Promise.resolve();

    expect(takes.state(TAKE).status.state).toBe("ready");
    stop();
  });

  it("reconciles the same take on reopening its project and drops the former request", async () => {
    const { port, takes, files, storage } = setup();
    const answers: ((status: MusicAnalysisStatus) => void)[] = [];

    port.requestMusicAnalysis = () =>
      new Promise((resolve) => {
        answers.push(resolve);
      });

    const stop = takes.start();
    const previous = files.get();

    storage.seed("/mem/other.nodaw", previous);
    await files.openProject("/mem/other.nodaw");

    expect(answers).toHaveLength(2);
    expect(port.cancelled).toEqual([TAKE]);
    answers[0]?.({ state: "failed", message: "old open" });
    answers[1]?.({ state: "ready" });
    await Promise.resolve();

    expect(takes.state(TAKE).status.state).toBe("ready");
    stop();
  });

  it("requests every audio take of the project once and follows its progress", async () => {
    const { port, takes, files } = setup();
    const stop = takes.start();

    await Promise.resolve();
    files.update({ ...files.get(), name: "Renamed" }, "rename", "project");
    port.emit(progress("separate"));

    expect(port.requested).toEqual([TAKE]);
    expect(takes.state(TAKE)).toEqual({ sha256: TAKE, status: { state: "running", stage: "separate", fraction: 0.5 }, etaSeconds: 3 });

    port.emit(progress("clean-vocals", "clean-vocals"));

    expect(takes.state(TAKE).status.state).toBe("running");
    expect(takes.cleanState(TAKE).status).toEqual({ state: "running", stage: "clean-vocals", fraction: 0.5 });
    stop();
  });

  it("waits until a take settles, with the failure's reason, and stops with the turn", async () => {
    const { port, takes } = setup();

    takes.start();

    const settled = takes.settled(TAKE);

    await Promise.resolve();
    port.emit(progress("failed"));

    await expect(settled).resolves.toMatchObject({ status: { state: "failed", message: "decoder broke" } });

    const controller = new AbortController();
    const waiting = takes.settled(NOTES, controller.signal);

    controller.abort(new Error("turn stopped"));

    await expect(waiting).rejects.toThrow("turn stopped");
  });

  it("canceling a take stops its clean vocal pass too", async () => {
    const { port, takes, files } = setup();

    takes.start();
    await takes.requestCleanVocals(TAKE);

    expect(takes.cleanState(TAKE).status.state).toBe("queued");

    const revision = files.revision;
    const analysisRevision = takes.revision(TAKE);

    await takes.cancel(TAKE);

    expect(takes.cleanState(TAKE).status.state).toBe("idle");
    expect(port.requested).toEqual([TAKE]);
    expect(takes.revision(TAKE)).toBe(analysisRevision + 1);
    expect(files.revision).toBe(revision + 1);
  });

  it("stores a finished job in the saved project, but not an answer from the cache", async () => {
    const { port, takes, files } = setup();

    takes.start();
    await Promise.resolve();

    const before = files.revision;

    port.requestStatus = { state: "ready" };
    await takes.retry(TAKE);
    expect(files.revision).toBe(before);

    port.emit(progress("ready"));
    expect(files.revision).toBe(before + 1);
    expect(files.get().files.some((file) => file.sha256 === TAKE)).toBe(true);
  });

  it("lets go of another project's takes and cancels their queued work", async () => {
    const { port, takes, files } = setup();

    takes.start();
    await Promise.resolve();
    expect(takes.state(TAKE).status.state).toBe("queued");

    files.createProject("Other");

    expect(takes.state(TAKE).status.state).toBe("idle");
    expect(port.cancelled).toEqual([TAKE]);

    port.emit(progress("separate"));
    expect(takes.state(TAKE).status.state).toBe("idle");
  });
});
