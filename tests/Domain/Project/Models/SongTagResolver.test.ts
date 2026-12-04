import { describe, expect, it } from "vitest";

import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { SongMetadataEdits } from "@/Domain/Project/Models/SongMetadataEdits";
import { SongTagResolver } from "@/Domain/Project/Models/SongTagResolver";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";

const NOW = "2026-10-23T12:00:00.000Z";
const APP = { artist: "Ada Veter", composer: "Ada Veter", copyright: "© {year} {artist}", label: "Snowfield" };
const HEADER = { tempo: 92.4, keyTonic: "f#", keyMode: "aeolian" };

function project(): ProjectFile
{
  const base = ProjectFileFactory.create({ name: "Winter Tapes", now: () => NOW });
  const withSecond = ProjectSongEdits.create(base, { name: "Thaw", now: NOW }).project;

  return WorkspaceFileEdits.add(withSecond, [{ name: "cover.png", mediaType: "image/png", sizeBytes: 10, sha256: "a".repeat(64) }], NOW).project;
}

describe("SongTagResolver", () => {
  it("credits each field from the song, else the album, else the user's own, and fills the copyright line", () => {
    const album = SongMetadataEdits.project(project(), { authorship: true, credits: { composer: "Ilya Sneg" }, album: null, genre: "Ambient", year: "2025", cover: "f1", excluded: [] }, NOW);
    const song = album.songs[1];

    if (song === undefined) {
      throw new Error("two songs");
    }

    const edited = SongMetadataEdits.song(album, song.id, { ...song.metadata, credits: { artist: "Ada Veter feat. Ilya" }, isrc: "ua-abc-25-00002" }, NOW);
    const tags = SongTagResolver.resolve({ project: edited, song: edited.songs[1] ?? song, authorship: APP, header: HEADER, year: "2026" });

    expect(tags).toEqual({
      title: "Thaw",
      artist: "Ada Veter feat. Ilya",
      albumArtist: "Ada Veter",
      album: "Winter Tapes",
      composer: "Ilya Sneg",
      copyright: "© 2025 Ada Veter feat. Ilya",
      label: "Snowfield",
      isrc: "UA-ABC-25-00002",
      genre: "Ambient",
      date: "2025",
      track: 2,
      trackTotal: 2,
      bpm: 92,
      key: "F#m",
      cover: "a".repeat(64),
    });
  });

  it("writes no credit at all when the album switches authorship off, and no cover once its picture leaves the project", () => {
    const off = SongMetadataEdits.project(project(), { authorship: false, credits: { artist: "Someone" }, album: "Tapes", genre: null, year: null, cover: "f1", excluded: [] }, NOW);
    const song = off.songs[0];

    if (song === undefined) {
      throw new Error("a song");
    }

    const tags = SongTagResolver.resolve({ project: off, song, authorship: APP, header: null, year: "2026" });

    expect(tags).toEqual({ title: "Song 1", album: "Tapes", date: "2026", track: 1, trackTotal: 2, cover: "a".repeat(64) });

    const removed = WorkspaceFileEdits.remove(off, "f1");

    expect(removed.metadata.cover).toBeNull();
    expect(SongTagResolver.resolve({ project: removed, song: removed.songs[0] ?? song, authorship: APP, header: null, year: "2026" }).cover).toBeUndefined();
  });

  it("leaves out a copyright line that names an artist nobody set, and spells keys as TKEY does", () => {
    const song = project().songs[0];

    if (song === undefined) {
      throw new Error("a song");
    }

    expect(SongTagResolver.resolve({ project: project(), song, authorship: { copyright: "© {year} {artist}" }, header: null, year: "2026" }).copyright).toBeUndefined();
    expect([SongTagResolver.key("Bb", "ionian"), SongTagResolver.key("c", "dorian"), SongTagResolver.key("H", "major")]).toEqual(["Bb", "Cm", null]);
  });

  it("leaves out what the song or the album excludes, inherited or not, and the album cover for one song", () => {
    const album = SongMetadataEdits.project(project(), { authorship: true, credits: {}, album: null, genre: null, year: null, cover: "f1", excluded: ["label"] }, NOW);
    const song = album.songs[0];

    if (song === undefined) {
      throw new Error("a song");
    }

    const edited = SongMetadataEdits.song(album, song.id, { ...song.metadata, excluded: ["composer", "albumArtist", "cover"] }, NOW);
    const tags = SongTagResolver.resolve({ project: edited, song: edited.songs[0] ?? song, authorship: APP, header: null, year: "2026" });

    expect(tags).toEqual({ title: "Song 1", artist: "Ada Veter", album: "Winter Tapes", copyright: "© 2026 Ada Veter", date: "2026", track: 1, trackTotal: 2 });

    expect(SongTagResolver.resolve({ project: edited, song: edited.songs[1] ?? song, authorship: APP, header: null, year: "2026" })).toMatchObject({
      composer: "Ada Veter",
      albumArtist: "Ada Veter",
      cover: "a".repeat(64),
    });
  });
});
