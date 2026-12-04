import { describe, expect, it } from "vitest";

import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { MusicAnalysisStatus, PreparedTakeClip, TakeClipRequest } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeCleanRequests } from "@/Application/Projects/Takes/Models/TakeCleanRequests";
import { TakeClipStore } from "@/Application/Projects/Takes/Models/TakeClipStore";
import type { TakeMetadata } from "@/Domain/Music/Takes/Interfaces/TakeMetadata";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { FakeMusicAnalysisPort } from "@test/Fakes/FakeMusicAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const SHA = "d".repeat(64);
const OTHER = "e".repeat(64);

const REQUEST: TakeClipRequest = {
  sha256: SHA,
  file: "vocals.flac",
  sourceSha256: "a".repeat(64),
  fileStartSeconds: 0,
  sourceBeats: [0, 0.6],
  targetBeats: [0, 0.5],
  semitones: 0,
  keepFormants: true,
};

const SCORE = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form A:4
take B = f1 "takeB.mp3"
track vox take=B stem=vocals role=lead
vox A audio from=1 bars=4
`;

function deferred<T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void; readonly reject: (error: Error) => void }
{
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;

  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, resolve, reject };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function setup(
  options: { readonly metadata?: () => Promise<TakeMetadata | null> } = {},
): Promise<{ readonly port: FakeMusicAnalysisPort; readonly store: TakeClipStore; readonly files: ProjectFileService; readonly takes: TakeAnalyses; readonly stop: () => void }>
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const created = files.createProject("Clips");

  const added = WorkspaceFileEdits.add(created, [
    { name: "takeB.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: SHA },
    { name: "takeC.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: OTHER },
  ], "2026-10-10T00:00:00Z");

  const port = new FakeMusicAnalysisPort();
  const analysis = SyntheticTake.analysis({ tempo: 100, tonic: 9, mode: "minor", sections: [{ bars: 8, chords: ["9:min"], timbre: 1, loudness: -12, lyrics: "la" }] });

  files.update(added.project, "add takes", "files");
  port.requestStatus = { state: "ready" };
  port.analyses.set(SHA, { ...analysis, stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] } } as unknown as SongAnalysis);

  const takes = new TakeAnalyses(files, port);
  const store = new TakeClipStore({ files, takes, cards: { metadataOf: options.metadata ?? (() => Promise.resolve(null)) }, port });
  const stops = [takes.start(), store.start()];

  await flush();

  return { port, store, files, takes, stop: () => stops.forEach((stop) => stop()) };
}

describe("TakeClipStore", () => {
  it("reads a take's analysis and its usable sources when a compile waits for it", async () => {
    const { store, port, stop } = await setup();

    port.sources.set(SHA, { stems: [{ name: "vocals", sha256: "a".repeat(64) }], clean: [] });

    expect(store.take("f1")?.analysis).toBeNull();
    expect(store.take("f9")).toBeNull();
    expect(await store.prepare({ clips: [], clean: [], analyses: [SHA] })).toBe(true);
    expect(store.take("f1")).toMatchObject({ stems: { vocals: "a".repeat(64) }, clean: [] });
    expect(store.take("f1")?.analysis?.grid.tempo).toBe(100);
    stop();
  });

  it("prepares each clip once and remembers why one failed", async () => {
    const { port, store, stop } = await setup();

    expect(await store.prepare({ clips: [{ key: "a", request: REQUEST }], clean: [], analyses: [] })).toBe(true);
    expect(await store.prepare({ clips: [{ key: "a", request: REQUEST }], clean: [], analyses: [] })).toBe(false);
    expect(store.prepared("a")).toEqual({ path: "@takes/1.wav", frames: 24_000, elapsedMs: 1 });
    expect(port.prepared).toHaveLength(1);

    port.prepareTakeClip = () => Promise.reject(new Error("no stems here"));

    expect(await store.prepare({ clips: [{ key: "b", request: { ...REQUEST, semitones: 2 } }], clean: [], analyses: [] })).toBe(true);
    expect(store.failure("b")).toBe("no stems here");
    stop();
  });

  it("stops waiting for a preparation when stopped, canceling it when no one else waits", async () => {
    const { port, store, stop } = await setup();
    const answer = deferred<PreparedTakeClip>();
    const controller = new AbortController();

    port.prepareTakeClip = () => answer.promise;

    const waiting = store.prepare({ clips: [{ key: "a", request: REQUEST }], clean: [], analyses: [] }, { signal: controller.signal });

    controller.abort(new Error("turn stopped"));
    await expect(waiting).rejects.toThrow("turn stopped");
    expect(port.cancelledClips).toEqual(["clip-1"]);

    answer.reject(new Error("cancelled"));
    await flush();
    expect(store.failure("a")).toBeUndefined();
    stop();
  });

  it("waits for the clean vocal's acknowledgement and pass, stops with the signal, and asks again after the pack arrives", async () => {
    const { port, store, takes, stop } = await setup();
    const acknowledged = deferred<MusicAnalysisStatus>();
    const span = { sha256: SHA, start: 1, end: 9 };

    port.requestCleanVocals = () => acknowledged.promise;

    const finished = store.prepare({ clips: [], clean: [span], analyses: [] }, { waitForClean: true });
    let done = false;

    void finished.then(() => {
      done = true;
    });

    await flush();
    expect(done).toBe(false);

    acknowledged.resolve({ state: "queued" });
    await flush();
    expect(takes.cleanState(SHA).status.state).toBe("queued");
    expect(done).toBe(false);

    port.emit({ sha256: SHA, job: "clean-vocals", stage: "ready", fraction: 1, etaSeconds: null });
    await finished;

    const controller = new AbortController();

    port.requestCleanVocals = () => Promise.resolve({ state: "running", stage: "separate", fraction: 0.2 });

    const running = store.prepare({ clips: [], clean: [{ ...span, end: 20 }], analyses: [] }, { waitForClean: true, signal: controller.signal });

    await flush();
    controller.abort(new Error("export stopped"));
    await expect(running).rejects.toThrow("export stopped");

    const asked: number[] = [];

    port.requestCleanVocals = () => {
      asked.push(1);

      return Promise.resolve({ state: "unavailable", message: "no pack" });
    };

    await store.prepare({ clips: [], clean: [{ ...span, end: 30 }], analyses: [] });
    await store.prepare({ clips: [], clean: [{ ...span, end: 30 }], analyses: [] });
    expect(asked).toHaveLength(1);

    store.retryUnavailable();
    await store.prepare({ clips: [], clean: [{ ...span, end: 30 }], analyses: [] });
    expect(asked).toHaveLength(2);
    stop();
  });

  it("cancels the wait before a clean request is acknowledged", async () => {
    const { port, store, stop } = await setup();
    const acknowledged = deferred<MusicAnalysisStatus>();
    const controller = new AbortController();

    port.requestCleanVocals = () => acknowledged.promise;

    const waiting = store.prepare({ clips: [], clean: [{ sha256: SHA, start: 1, end: 9 }], analyses: [] }, { waitForClean: true, signal: controller.signal });
    const rejected = expect(waiting).rejects.toThrow("stopped before acknowledgement");

    await flush();
    controller.abort(new Error("stopped before acknowledgement"));
    await rejected;
    acknowledged.resolve({ state: "unavailable", message: "no pack" });
    await flush();
    stop();
  });

  it("does not let an old read remove the new generation's in-flight read", async () => {
    const oldMetadata = deferred<TakeMetadata | null>();
    const newMetadata = deferred<TakeMetadata | null>();
    let reads = 0;

    const { store, files, stop } = await setup({ metadata: () => (++reads === 1 ? oldMetadata.promise : newMetadata.promise) });
    const first = store.prepare({ clips: [], clean: [], analyses: [SHA] });

    await flush();
    files.assets.clear();
    files.update({ ...files.get(), name: "Reloaded" }, "reload assets", "files");
    await flush();

    const second = store.prepare({ clips: [], clean: [], analyses: [SHA] });

    await flush();
    oldMetadata.resolve(null);
    expect(await first).toBe(false);

    const joined = store.prepare({ clips: [], clean: [], analyses: [SHA] });

    await flush();
    expect(reads).toBe(2);
    newMetadata.resolve(null);
    expect(await second).toBe(true);
    expect(await joined).toBe(true);
    stop();
  });

  it("keeps a new clean request deduplicated when an old generation's acknowledgement fails", async () => {
    const { port, takes, stop } = await setup();
    const requests = new TakeCleanRequests(takes);
    const oldAnswer = deferred<MusicAnalysisStatus>();
    const newAnswer = deferred<MusicAnalysisStatus>();
    const span = { sha256: SHA, start: 1, end: 9 };
    let calls = 0;

    port.requestCleanVocals = () => (++calls === 1 ? oldAnswer.promise : newAnswer.promise);

    const first = requests.ask([span]);

    requests.clear();

    const second = requests.ask([span]);

    oldAnswer.reject(new Error("old request failed"));
    await first;

    const joined = requests.ask([span]);

    expect(calls).toBe(2);
    newAnswer.resolve({ state: "queued" });
    await Promise.all([second, joined]);
    requests.clear();
    stop();
  });

  it("retries a clean pass canceled after its queued acknowledgement", async () => {
    const { port, store, stop } = await setup();
    const jobs = { clips: [], clean: [{ sha256: SHA, start: 1, end: 9 }], analyses: [] };
    let calls = 0;

    port.requestCleanVocals = () => {
      calls += 1;

      return Promise.resolve({ state: "queued" });
    };

    await store.prepare(jobs);
    await flush();
    port.emit({ sha256: SHA, job: "clean-vocals", stage: "idle", fraction: 0, etaSeconds: null });
    store.retryUnavailable();
    await store.prepare(jobs);
    await flush();
    expect(calls).toBe(2);
    stop();
  });

  it("lists every song's played stems for the save, whether the take was read or not", async () => {
    const { store, files, port, stop } = await setup();
    const project = files.get();

    port.analyses.set(OTHER, port.analyses.get(SHA)!);
    const other = SCORE.replace('take B = f1 "takeB.mp3"', 'take C = f2 "takeC.mp3"').replace("take=B stem=vocals", "take=C stem=drums").replace("vox A audio", "vox A audio");

    files.update({ ...project, songs: [{ ...project.songs[0]!, score: SCORE }, { ...project.songs[0]!, id: "s2", name: "Two", score: other }] }, "songs", "song");

    expect(await store.stemFiles()).toEqual([
      { sha256: SHA, stem: "vocals", file: "vocals.flac", sourceSha256: `vocals-${SHA}`.slice(0, 64) },
      { sha256: OTHER, stem: "drums", file: "drums.flac", sourceSha256: `drums-${OTHER}`.slice(0, 64) },
    ]);

    expect(store.problems(SCORE)).toEqual([]);

    await store.prepare({ clips: [], clean: [], analyses: [SHA] });

    expect(store.problems(SCORE.replace("from=1 bars=4", "from=7 bars=4")).map((problem) => problem.message)).toEqual(["Take B has 8 bars; from=7 bars=4 reaches bar 10."]);

    files.update({ ...files.get(), songs: [{ ...files.get().songs[0]!, score: SCORE.replace("vox A audio from=1 bars=4\n", "") }] }, "song", "song");
    expect(await store.stemFiles()).toEqual([]);
    stop();
  });

  it("never fails a save: a clip waiting for its clean vocal carries the fast vocal, an unanalyzed take nothing", async () => {
    const { store, files, stop } = await setup();
    const waiting = SCORE.replace("from=1 bars=4", "from=1 bars=4 separation=clean");
    const unanalysed = SCORE.replace('take B = f1 "takeB.mp3"', 'take C = f2 "takeC.mp3"').replace("take=B", "take=C");
    const project = files.get();

    files.update({ ...project, songs: [{ ...project.songs[0]!, score: waiting }, { ...project.songs[0]!, id: "s2", name: "Two", score: unanalysed }] }, "songs", "song");

    expect(await store.stemFiles()).toEqual([{ sha256: SHA, stem: "vocals", file: "vocals.flac", sourceSha256: `vocals-${SHA}`.slice(0, 64) }]);
    stop();
  });

  it("drops a read that crossed a change of project, and lets a removed take go", async () => {
    const metadata = deferred<TakeMetadata | null>();
    const { store, files, port, stop } = await setup({ metadata: () => metadata.promise });
    const reading = store.prepare({ clips: [], clean: [], analyses: [SHA] });

    await flush();
    files.createProject("Another");
    metadata.resolve(null);
    expect(await reading).toBe(false);
    expect(store.take("f1")).toBeNull();
    stop();

    const second = await setup();
    const answer = deferred<PreparedTakeClip>();

    second.port.prepareTakeClip = () => answer.promise;
    void second.store.prepare({ clips: [{ key: "a", request: REQUEST }], clean: [], analyses: [] }).catch(() => undefined);
    second.files.update(WorkspaceFileEdits.remove(second.files.get(), "f1"), "remove", "files");
    expect(second.port.cancelledClips).toEqual(["clip-1"]);
    expect(port.cancelledClips).toEqual([]);
    second.stop();
  });

  it("resolves only the played clean region of an inactive song before its take was loaded", async () => {
    const { store, files, port, stop } = await setup();
    const region = { start: 0, end: 12, sha256: "a".repeat(64), model: "portable/old-model" };
    const unused = { ...region, start: 15, end: 20, sha256: "b".repeat(64) };
    const analysis = port.analyses.get(SHA)!;

    port.analyses.set(SHA, { ...analysis, stems: { ...analysis.stems, vocalsClean: [region, unused] } });
    port.sources.set(SHA, { stems: [], clean: [region, unused] });

    const project = files.get();

    files.update({ ...project, songs: [{ ...project.songs[0]! }, { ...project.songs[0]!, id: "s2", name: "Inactive", score: SCORE }] }, "songs", "song");
    expect(store.take("f1")?.analysis).toBeNull();
    expect(await store.stemFiles()).toEqual([{ sha256: SHA, stem: "vocals", file: `vocals.clean.0-12000.${region.sha256.slice(0, 8)}.flac`, sourceSha256: region.sha256 }]);
    expect(files.currentSong()?.id).toBe("s1");
    stop();
  });
});
