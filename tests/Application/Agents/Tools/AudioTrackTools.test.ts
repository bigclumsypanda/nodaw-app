import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

function service(): ProjectFileService
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Audio tracks");
  files.update(SongScores.with(files, EXAMPLE_SCORE), "seed", "test");
  files.update(WorkspaceFileEdits.add(files.get(), [{ name: "takeB.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: "b".repeat(64) }], "2026-10-10T00:00:00Z").project, "take", "files");

  return files;
}

async function call(files: ProjectFileService, name: string, input: Record<string, unknown>, takeClips?: TakeClipSources)
{
  const tool = AgentToolSetFactory.create({ projectFiles: files, ...(takeClips === undefined ? {} : { takeClips: { ...takeClips, prepare: () => Promise.resolve(true), subscribe: () => () => {} } }) })
    .find((entry) => entry.name === name);

  return tool!.handle(input, { contextKey: "test", isCurrent: () => true });
}

async function revision(files: ProjectFileService): Promise<string>
{
  const outcome = await call(files, "get_song", {});

  return outcome.ok ? (outcome.data as { revision: string }).revision : "";
}

describe("audio tracks through the agent's tools", () => {
  it("applies the valid audio and note tracks of a batch and leaves out a bad take on its own", async () => {
    const files = service();

    const outcome = await call(files, "write_tracks", {
      revision: await revision(files),
      tracks: [
        { id: "vox", take: "takeB.mp3", stem: "vocals", clips: [{ section: "A", kind: "audio", params: { from: 1, bars: 4 } }] },
        { id: "ghost", take: "missing.mp3", clips: [{ section: "B", kind: "audio", params: { from: 1, bars: 4 } }] },
        { id: "keys", role: "keys", sound: "synth/e-piano", clips: [{ section: "A", kind: "chord" }] },
      ],
    });

    const score = files.currentSong()?.score ?? "";

    expect(outcome.ok).toBe(true);
    expect(score).toContain('take takeB = f1 "takeB.mp3"');
    expect(score).toContain("track vox take=takeB stem=vocals role=lead");
    expect(score).toContain("vox A audio from=1 bars=4");
    expect(score).toContain("track keys sound=synth/e-piano role=keys");
    expect(score).not.toContain("ghost");
    expect(outcome.ok && (outcome.data as { notApplied?: string[] }).notApplied).toEqual(["track ghost: `missing.mp3` is not an audio file of the project (give its id, e.g. f3, or its name)"]);
  });

  it("refuses a batch whose only item is a bad take, and edit_track leaves out an audio clip on a note track", async () => {
    const files = service();
    const refused = await call(files, "write_tracks", { revision: await revision(files), tracks: [{ id: "ghost", take: "f9", stem: "vocals" }] });

    expect(refused).toMatchObject({ ok: false });
    expect(!refused.ok && refused.error).toContain("track ghost: `f9` is not an audio file");

    await call(files, "write_tracks", { revision: await revision(files), tracks: [{ id: "vox", take: "f1", clips: [{ section: "A", kind: "audio", params: { from: 1, bars: 4 } }] }] });

    const edited = await call(files, "edit_track", {
      revision: await revision(files),
      edits: [
        { address: "vox@A", set: { kind: "audio", params: { from: 5, bars: 4 } } },
        { address: "bass@A", set: { kind: "audio", params: { from: 1, bars: 2 } } },
      ],
    });

    expect(files.currentSong()?.score).toContain("vox A audio from=5 bars=4");
    expect(edited.ok && JSON.stringify((edited.data as { notApplied?: string[] }).notApplied)).toContain("bass@A");
  });

  it("read_track names an audio track's take and stem and maps its vocal onto the song's bars", async () => {
    const files = service();
    const analysis = SyntheticTake.analysis({ tempo: 120, tonic: 0, mode: "major", sections: [{ bars: 8, chords: ["0:maj"], timbre: 1, loudness: -14, lyrics: "la la", melody: [0, 4, 7, 4] }] });

    const takes: TakeClipSources = {
      take: (fileId) => (fileId === "f1" ? { sha256: "b".repeat(64), name: "takeB.mp3", analysis: analysis as unknown as SongAnalysis, metadata: null, stems: {}, clean: [] } : null),
      prepared: () => undefined,
      failure: () => undefined,
    };

    await call(files, "write_tracks", {
      revision: await revision(files),
      tracks: [{ id: "vox", take: "takeB.mp3", stem: "vocals", clips: [{ section: "A", kind: "audio", params: { from: 1, bars: 4 } }] }],
    });

    const outcome = await call(files, "read_track", { track: "vox" }, takes);
    const data = (outcome.ok ? outcome.data : {}) as { track: Record<string, string>; vocalMap?: { sections: string[]; bars: string[] } };

    expect(data.track).toMatchObject({ take: "takeB", stem: "vocals" });
    expect(data.vocalMap?.sections[0]).toMatch(/^A \(bars 5–12\) \w+ — .* · voice .* · from take bars 1–4 at [\d.]+× its speed, .* st · clips cover 50 % of its time \(no clip in bars 9–12\)$/u);
    expect(data.vocalMap?.bars).toHaveLength(16);
    expect(data.vocalMap?.bars).toContain("bar 9 (A): no clip plays the take here");
  });
});
