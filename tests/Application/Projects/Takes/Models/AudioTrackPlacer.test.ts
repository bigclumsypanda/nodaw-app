import { describe, expect, it } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { AudioTrackPlacer } from "@/Application/Projects/Takes/Models/AudioTrackPlacer";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const SCORE = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form intro:4 verse:8
`;

function project(score: string): ProjectFileService
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const created = files.createProject("Placed");

  const added = WorkspaceFileEdits.add(created, [
    { name: "loop.wav", mediaType: "audio/wav", sizeBytes: 1000, sha256: "a".repeat(64) },
    { name: "notes.md", mediaType: "text/markdown", sizeBytes: 10, sha256: "b".repeat(64) },
  ], "2026-10-23T00:00:00Z").project;

  files.update({ ...added, songs: [{ ...added.songs[0]!, score }] }, "files", "files");

  return files;
}

describe("AudioTrackPlacer", () => {
  it("makes each audio file a track playing it as it is from a section, and leaves other files out", () => {
    const files = project(SCORE);
    const placed = AudioTrackPlacer.place(files, files.get().files, "verse");

    expect(placed).toEqual({ tracks: ["audio"], error: null });
    expect(files.currentSong()?.score).toContain("track audio take=loop stem=original role=keys");
    expect(files.currentSong()?.score).toContain("audio verse audio warp=off");

    expect(AudioTrackPlacer.place(files, files.get().files, "bridge").tracks).toEqual(["audio-2"]);
    expect(files.currentSong()?.score).toContain("audio-2 intro audio warp=off");
  });

  it("says when the song has no section yet", () => {
    const files = project("song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1\n");

    expect(AudioTrackPlacer.place(files, files.get().files, null)).toEqual({ tracks: [], error: "no-section" });
  });

  it("places nothing while the edit lock holds (the song plays, the assistant works)", () => {
    const files = project(SCORE);
    const release = files.editLock.acquire("playback");

    expect(AudioTrackPlacer.place(files, files.get().files, "verse")).toEqual({ tracks: [], error: "locked" });
    expect(files.currentSong()?.score).not.toContain("track audio");
    release();
  });
});
