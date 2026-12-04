import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function soundtrack()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  files.createProject("Soundtrack");
  files.update(SongScores.with(files, EXAMPLE_SCORE), "seed", "test");

  const tools = AgentToolSetFactory.create({ projectFiles: files });

  const call = async (name: string, input: Record<string, unknown>) => {
    const tool = tools.find((entry) => entry.name === name);

    if (tool === undefined) {
      throw new Error(`missing tool ${name}`);
    }

    return tool.handle(input, { contextKey: "test", isCurrent: () => true });
  };

  return { files, call };
}

describe("songs tool", () => {
  it("creates a named song, makes it active and returns the revision the next edit needs", async () => {
    const { files, call } = soundtrack();
    const created = await call("songs", { action: "create", name: "Battle" });

    expect(created).toMatchObject({ ok: true, data: { song: { id: "s2", name: "Battle", active: true } } });
    expect(files.activeSong().id).toBe("s2");

    const revision = created.ok ? (created.data as { revision: string }).revision : "";
    const header = await call("set_song", { revision, header: { tempo: 150 } });

    expect(header).toMatchObject({ ok: true, summary: expect.stringContaining(`in song s2 "Battle"`) as unknown });
    expect(files.get().songs.map((song) => /tempo=(\d+)/u.exec(song.score)?.[1])).toEqual(["92", "150"]);
  });

  it("reads another song without switching, and names the song a stale revision belongs to", async () => {
    const { files, call } = soundtrack();
    const first = await call("get_song", {});
    const firstRevision = first.ok ? (first.data as { revision: string }).revision : "";

    await call("songs", { action: "create", name: "Battle" });

    const other = await call("get_song", { song: "Song 1" });

    expect(other).toMatchObject({ ok: true, data: { song: { id: "s1", active: false }, revision: firstRevision } });
    expect(other.ok ? other.summary : "").toContain("read-only");
    expect(files.activeSong().id).toBe("s2");

    const track = await call("read_track", { track: "pad", song: "s1" });

    expect(track).toMatchObject({ ok: true });

    const stale = await call("set_mix", { revision: firstRevision, mix: [{ track: "pad", params: { level: -3 } }] });

    expect(stale.ok).toBe(false);
    expect(stale.ok ? "" : stale.error).toContain(`Revision ${firstRevision} is song s1 "Song 1", but the active song is s2 "Battle"`);
  });

  it("lists, switches, renames, duplicates and deletes songs, refusing what cannot apply", async () => {
    const { files, call } = soundtrack();

    await call("songs", { action: "duplicate", name: "Reprise" });

    const listed = await call("songs", { action: "list" });

    expect(listed).toMatchObject({ ok: true, data: { songs: [{ id: "s1", name: "Song 1", seconds: 104 }, { id: "s2", name: "Reprise", active: true }] } });
    expect(await call("songs", { action: "switch", song: "song 1" })).toMatchObject({ ok: true, data: { song: { id: "s1" } } });
    expect(files.activeSong().id).toBe("s1");
    expect(await call("songs", { action: "rename", song: "s2", name: "Song 1" })).toMatchObject({ ok: false });
    expect(await call("songs", { action: "rename", song: "s2", name: "Finale" })).toMatchObject({ ok: true });
    expect(await call("songs", { action: "delete", song: "s9" })).toMatchObject({ ok: false });
    expect(await call("songs", { action: "delete", song: "Finale" })).toMatchObject({ ok: true, data: { deleted: "s2", active: { id: "s1" } } });
    expect(await call("songs", { action: "delete" })).toMatchObject({ ok: false });
    expect(await call("songs", { action: "rename" })).toMatchObject({ ok: false });
  });

  it("sets a song's and the album's metadata as one Undo step each and lists what is set", async () => {
    const { files, call } = soundtrack();

    files.update(WorkspaceFileEdits.add(files.get(), [{ name: "cover.png", mediaType: "image/png", sizeBytes: 10, sha256: "e".repeat(64) }], files.get().createdAt).project, "picture", "files");

    const song = await call("songs", { action: "metadata", metadata: { artist: "Ada Veter", isrc: "ua-abc-26-00001", lyrics: "one\ntwo", cover: "cover.png" } });
    const album = await call("songs", { action: "album", metadata: { album: "Winter Tapes", authorship: false } });

    expect(song).toMatchObject({ ok: true });
    expect(album).toMatchObject({ ok: true });
    expect(files.get().songs[0]?.metadata).toMatchObject({ credits: { artist: "Ada Veter" }, isrc: "UA-ABC-26-00001", cover: "f1" });
    expect(files.get().metadata).toMatchObject({ album: "Winter Tapes", authorship: false });

    const listed = await call("songs", { action: "list" });

    expect(listed).toMatchObject({ ok: true, data: { songs: [{ metadata: { artist: "Ada Veter", lyrics: "2 lines", cover: "cover.png" } }], album: { album: "Winter Tapes", authorship: false } } });

    files.undo();
    expect(files.get().metadata.album).toBeNull();

    expect(await call("songs", { action: "metadata", metadata: { label: "Snowfield" } })).toMatchObject({ ok: false, error: expect.stringContaining("belongs to the album") as unknown });
    expect(await call("songs", { action: "metadata", metadata: { cover: "missing.png" } })).toMatchObject({ ok: false, error: expect.stringContaining("missing.png") as unknown });

    expect(await call("songs", { action: "metadata", metadata: { exclude: ["lyricist", "cover"] } })).toMatchObject({ ok: true });
    expect(files.get().songs[0]?.metadata).toMatchObject({ excluded: ["lyricist"], cover: "f1" });
    expect(await call("songs", { action: "metadata", metadata: { cover: "", exclude: ["cover"] } })).toMatchObject({ ok: true });
    expect(files.get().songs[0]?.metadata.excluded).toEqual(["lyricist", "cover"]);
    expect(await call("songs", { action: "album", metadata: { exclude: ["cover"] } })).toMatchObject({ ok: false, error: expect.stringContaining("cannot be left out") as unknown });

    expect(await call("songs", { action: "album", metadata: { year: 2027 } })).toMatchObject({ ok: true });
    expect(files.get().metadata.year).toBe("2027");
    expect(await call("songs", { action: "metadata", metadata: { composer: 7 } })).toMatchObject({ ok: false, error: expect.stringContaining("nothing was saved") as unknown });
  });
});
