import { describe, expect, it } from "vitest";

import { EMPTY_SONG_METADATA } from "@/Domain/Project/Config/EmptyMetadataConfig";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { SongMetadataEdits } from "@/Domain/Project/Models/SongMetadataEdits";
import { SongMetadataError } from "@/Domain/Project/Models/SongMetadataError";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";

const NOW = "2026-10-23T12:00:00.000Z";

function project()
{
  const files = [
    { name: "art.webp", mediaType: "image/webp", sizeBytes: 10, sha256: "a".repeat(64) },
    { name: "brief.pdf", mediaType: "application/pdf", sizeBytes: 10, sha256: "b".repeat(64) },
  ];

  return WorkspaceFileEdits.add(ProjectFileFactory.create({ now: () => NOW }), files, NOW).project;
}

describe("SongMetadataEdits", () => {
  it("keeps trimmed values, drops blanks to fall back, and returns the same project when nothing changes", () => {
    const start = project();
    const id = start.songs[0]?.id ?? "";
    const edited = SongMetadataEdits.song(start, id, { ...EMPTY_SONG_METADATA, credits: { artist: "  Ada  ", composer: "   " }, lyrics: "one\r\ntwo\n", cover: "f1" }, NOW);

    expect(edited.songs[0]?.metadata).toEqual({ ...EMPTY_SONG_METADATA, credits: { artist: "Ada" }, lyrics: "one\ntwo", cover: "f1" });
    expect(SongMetadataEdits.song(edited, id, edited.songs[0]?.metadata ?? EMPTY_SONG_METADATA, NOW)).toBe(edited);
  });

  it("refuses what an exported file could not carry", () => {
    const start = project();
    const id = start.songs[0]?.id ?? "";

    for (const bad of [{ year: "26" }, { isrc: "nope" }, { cover: "f2" }, { cover: "f9" }, { genre: "a\nb" }]) {
      expect(() => SongMetadataEdits.song(start, id, { ...EMPTY_SONG_METADATA, ...bad }, NOW)).toThrow(SongMetadataError);
    }
  });

  it("gives a duplicated song the credits and cover but not the recording's ISRC", () => {
    const start = project();
    const id = start.songs[0]?.id ?? "";
    const edited = SongMetadataEdits.song(start, id, { ...EMPTY_SONG_METADATA, credits: { artist: "Ada" }, isrc: "UAABC2600001", cover: "f1" }, NOW);
    const copy = ProjectSongEdits.duplicate(edited, id, { now: NOW }).song;

    expect(copy.metadata).toMatchObject({ credits: { artist: "Ada" }, cover: "f1", isrc: null });
  });

  it("drops an exclusion once the song sets that field or a cover of its own", () => {
    const start = project();
    const id = start.songs[0]?.id ?? "";
    const edited = SongMetadataEdits.song(start, id, { ...EMPTY_SONG_METADATA, credits: { lyricist: "Ilya" }, cover: "f1", excluded: ["lyricist", "producer", "cover"] }, NOW);

    expect(edited.songs[0]?.metadata.excluded).toEqual(["producer"]);
  });
});
