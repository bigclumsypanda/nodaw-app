import { describe, expect, it } from "vitest";

import { ProjectFileSerializer } from "@/Application/Projects/ProjectFiles/Models/ProjectFileSerializer";
import { EMPTY_SONG_METADATA } from "@/Domain/Project/Config/EmptyMetadataConfig";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { SongMetadataEdits } from "@/Domain/Project/Models/SongMetadataEdits";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";

describe("NoDAW project manifest", () => {
  it("round-trips identity, songs with their scores and freezes, engine, lock, pinned renders, files and portable guidance", () => {
    const created = ProjectFileFactory.create({ name: "Album" });
    const scored = ProjectSongEdits.withScore(created, "s1", "song tempo=90", created.createdAt);
    const second = ProjectSongEdits.create(scored, { name: "Battle", score: "song tempo=140", now: created.createdAt }).project;
    const base = ProjectSongEdits.withFrozen(second, "s2", [{ track: "lead", hash: "a".repeat(64), fingerprint: "ab12", frames: 48_000 }], created.createdAt);

    const withFiles = WorkspaceFileEdits.add(base, [{ name: "brief.pdf", mediaType: "application/pdf", sizeBytes: 2048, sha256: "c".repeat(64) }], created.createdAt).project;

    const project = {
      ...withFiles,
      engine: "0.1.0",
      dependencies: [{ id: "sfz/vcsl/upright", version: "1.0.0", hash: "sha256:abc" }],
      pinned: [{ entry: "song.wav", scope: "song" as const, section: null, revision: 7, gen: 1, engine: "0.1.0", createdAt: "2026-10-02T00:00:00Z" }],
      agentConfiguration: { ...base.agentConfiguration, instructions: { enabled: true, markdown: "Instrumental only", updatedAt: null } },
    };

    const entries = ProjectFileSerializer.toEntries(project);

    expect(JSON.parse(entries.manifestJson)).toMatchObject({ format: { id: "nodaw/project", version: 3 }, engine: "0.1.0", songs: [{ id: "s1", name: "Song 1" }, { id: "s2", name: "Battle" }] });
    expect(entries.songs).toEqual([{ id: "s1", score: "song tempo=90" }, { id: "s2", score: "song tempo=140" }]);
    expect(ProjectFileSerializer.fromEntries(entries)).toEqual(project);
  });

  it("writes only the metadata that is set and refuses covers that are not the project's pictures", () => {
    const created = ProjectFileFactory.create({ name: "Tapes" });
    const withCover = WorkspaceFileEdits.add(created, [{ name: "cover.jpg", mediaType: "image/jpeg", sizeBytes: 64, sha256: "d".repeat(64) }], created.createdAt).project;

    const album = SongMetadataEdits.project(
      withCover,
      { authorship: false, credits: { artist: "Ada" }, album: "Winter", genre: null, year: "2026", cover: "f1", excluded: ["label"] },
      created.createdAt,
    );

    const project = SongMetadataEdits.song(album, "s1", { ...EMPTY_SONG_METADATA, credits: { composer: "Ilya" }, lyrics: "one\ntwo", cover: "f1", excluded: ["producer"] }, created.createdAt);
    const entries = ProjectFileSerializer.toEntries(project);
    const manifest = JSON.parse(entries.manifestJson) as { metadata: unknown; songs: { metadata: unknown }[] };

    expect(manifest.metadata).toEqual({ authorship: "off", credits: { artist: "Ada" }, album: "Winter", year: "2026", cover: "f1", excluded: ["label"] });
    expect(manifest.songs[0]?.metadata).toEqual({ credits: { composer: "Ilya" }, lyrics: "one\ntwo", cover: "f1", excluded: ["producer"] });
    expect(ProjectFileSerializer.fromEntries(entries)).toEqual(project);
    expect(JSON.parse(ProjectFileSerializer.toEntries(created).manifestJson)).not.toHaveProperty("metadata");

    const foreign = entries.manifestJson.replace(/"cover":"f1"/g, '"cover":"f7"');

    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: foreign })).toThrow("f7");
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: entries.manifestJson.replace('"authorship":"off"', '"mood":"calm"') })).toThrow();
  });

  it("reads an earlier file's own MCP servers as entries for the agent library and its switches as the project's choices", () => {
    const entries = ProjectFileSerializer.toEntries(ProjectFileFactory.create({ name: "Fantasy" }));
    const manifest = JSON.parse(entries.manifestJson) as { agentConfiguration: Record<string, unknown> };

    const server = {
      id: "m-1",
      stableKey: "web",
      displayName: "Web",
      url: "https://mcp.example.com/mcp",
      enabled: false,
      transportPolicy: "streamable-http",
      authMode: "none",
      secretRef: null,
      timeoutMs: 30_000,
      allowedTools: null,
      deniedTools: [],
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
    };

    const { skillChoices: _skills, mcpChoices: _servers, ...earlier } = manifest.agentConfiguration;
    const opened = ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify({ ...manifest, agentConfiguration: { ...earlier, skills: [], mcpServers: [server] } }) });

    expect(opened.agentConfiguration.carried?.mcpServers.map((entry) => entry.stableKey)).toEqual(["web"]);
    expect(opened.agentConfiguration.mcpChoices).toEqual([{ id: "m-1", name: "web", enabled: false }]);
    expect(ProjectFileSerializer.fromEntries(ProjectFileSerializer.toEntries(opened))).toEqual(opened);
  });

  it("keeps the assistant's ways of asking, and lets a file that names none ask in both ways", () => {
    const created = ProjectFileFactory.create({ name: "Questions" });
    const project = { ...created, agentConfiguration: { ...created.agentConfiguration, interactions: { questions: false, soundChoices: true } } };
    const entries = ProjectFileSerializer.toEntries(project);
    const manifest = JSON.parse(entries.manifestJson) as { agentConfiguration: Record<string, unknown> };
    const { interactions: _interactions, ...earlier } = manifest.agentConfiguration;

    expect(ProjectFileSerializer.fromEntries(entries).agentConfiguration.interactions).toEqual({ questions: false, soundChoices: true });

    expect(ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify({ ...manifest, agentConfiguration: earlier }) }).agentConfiguration.interactions).toEqual({
      questions: true,
      soundChoices: true,
    });

    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify({ ...manifest, agentConfiguration: { ...earlier, interactions: { questions: true } } }) })).toThrow();
  });

  it("needs one score per listed song and refuses duplicate, unnamed or unsafe songs", () => {
    const entries = ProjectFileSerializer.toEntries(ProjectFileFactory.create());
    const manifest = JSON.parse(entries.manifestJson) as { songs: Array<Record<string, unknown>> };
    const song = manifest.songs[0] ?? {};
    const withSongs = (songs: readonly Record<string, unknown>[]): string => JSON.stringify({ ...manifest, songs });

    expect(ProjectFileSerializer.fromEntries({ ...entries, songs: [{ id: "s1", score: "song tempo=120" }] }).songs[0]?.score).toBe("song tempo=120");
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, songs: [{ id: "s1", score: "x".repeat(200_001) }] })).toThrow();
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, songs: [] })).toThrow();
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, songs: [{ id: "s2", score: "" }] })).toThrow();
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withSongs([]), songs: [] })).toThrow();
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withSongs([song, song]), songs: [{ id: "s1", score: "" }, { id: "s1", score: "" }] })).toThrow();
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withSongs([{ ...song, name: "  " }]) })).toThrow();
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withSongs([{ ...song, id: "../s1" }]), songs: [{ id: "../s1", score: "" }] })).toThrow();
  });

  it("refuses files whose name, type, size or hash the manifest cannot vouch for", () => {
    const entries = ProjectFileSerializer.toEntries(ProjectFileFactory.create());
    const manifest = JSON.parse(entries.manifestJson) as Record<string, unknown>;
    const file = { id: "f1", name: "cover.png", type: "image/png", size: 10, sha256: "a".repeat(64), addedAt: "2026-10-10T00:00:00Z" };
    const withFiles = (files: readonly Record<string, unknown>[]): string => JSON.stringify({ ...manifest, files });

    expect(ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withFiles([file]) }).files).toHaveLength(1);

    expect(ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withFiles([{ ...file, name: "take.mp3", type: "audio/mpeg", size: 60 * 1024 * 1024, analysis: { version: 1 } }]) }).files)
      .toHaveLength(1);

    for (
      const broken of [{ name: "cover.pdf" }, { type: "video/mp4", name: "clip.mp4" }, { size: 0 }, { size: 40 * 1024 * 1024 }, { sha256: "xyz" }, { id: "x1" }, { name: "../cover.png" }, {
        analysis: { version: 1 },
      }]
    ) {
      expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withFiles([{ ...file, ...broken }]) })).toThrow();
    }

    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: withFiles([file, { ...file, id: "f2", name: "COVER.png" }]) })).toThrow();
  });

  it("rejects other formats, older and future versions and invalid identities", () => {
    const entries = ProjectFileSerializer.toEntries(ProjectFileFactory.create());

    const manifest = JSON.parse(entries.manifestJson) as {
      format: { id: string; version: number };
      project: { id: string };
      pinned?: Array<{ entry: string; scope: string; section: string | null; revision: number; gen: number; engine: string; createdAt: string }>;
      dependencies?: Array<{ id: string; version: string; hash: string }>;
    };

    manifest.format.id = "nosvg/project";
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify(manifest) })).toThrow();
    manifest.format.id = "nodaw/project";
    manifest.format.version = 4;
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify(manifest) })).toThrow();
    manifest.format.version = 2;
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify(manifest) })).toThrow();
    manifest.format.version = 3;
    manifest.project.id = "../escape";
    expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify(manifest) })).toThrow();
  });

  it("rejects malformed dependency and pinned metadata", () => {
    const entries = ProjectFileSerializer.toEntries(ProjectFileFactory.create());

    for (
      const patch of [
        { dependencies: [{ id: "/absolute", version: "1", hash: "h" }] },
        { dependencies: [{ id: "ok", version: "", hash: "h" }] },
        { dependencies: new Array(513).fill({ id: "ok", version: "1", hash: "h" }) },
        { pinned: [{ entry: "sub/dir.wav", scope: "song", section: null, revision: 1, gen: 1, engine: "e", createdAt: "t" }] },
        { pinned: [{ entry: "song.flac", scope: "song", section: null, revision: 1, gen: 1, engine: "e", createdAt: "t" }] },
        { pinned: [{ entry: "song.wav", scope: "section", section: null, revision: 1, gen: 1, engine: "e", createdAt: "t" }] },
        { pinned: [{ entry: "song.wav", scope: "song", section: null, revision: -1, gen: 1, engine: "e", createdAt: "t" }] },
      ]
    ) {
      const manifest = { ...JSON.parse(entries.manifestJson) as Record<string, unknown>, ...patch };
      expect(() => ProjectFileSerializer.fromEntries({ ...entries, manifestJson: JSON.stringify(manifest) })).toThrow();
    }
  });
});
