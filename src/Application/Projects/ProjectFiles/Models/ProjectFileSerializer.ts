import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";
import type { ProjectDependencyLock } from "@/Domain/Project/Types/ProjectDependencyLock";
import type { ProjectId } from "@/Domain/Project/Types/ProjectId";
import type { ProjectPinnedRender } from "@/Domain/Project/Types/ProjectPinnedRender";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import { MANIFEST_FIELDS, PROJECT_FORMAT_VERSION } from "../Config/ProjectManifestConfig";
import type { ProjectFileEntries } from "../Interfaces/ProjectFileEntries";
import type { ProjectTextAssetRequest } from "../Types/ProjectAssetsRequest";
import { CanonicalJson } from "./CanonicalJson";
import { MetadataManifestCodec } from "./MetadataManifestCodec";
import { PluginManifestCodec } from "./PluginManifestCodec";
import { PluginSoundCodec } from "./PluginSoundCodec";
import { ProjectAgentConfigurationDecoder } from "./ProjectAgentConfigurationDecoder";
import { ProjectFieldReader } from "./ProjectFieldReader";
import { SongManifestCodec } from "./SongManifestCodec";
import { WorkspaceFileManifestCodec } from "./WorkspaceFileManifestCodec";

export class ProjectFileSerializer
{
  static toEntries(project: ProjectFile): ProjectFileEntries
  {
    const metadata = MetadataManifestCodec.encodeProject(project.metadata);

    return {
      manifestJson: CanonicalJson.stringify({
        format: { id: "nodaw/project", version: PROJECT_FORMAT_VERSION },
        project: { id: project.id, name: project.name, createdAt: project.createdAt, updatedAt: project.updatedAt },
        songs: SongManifestCodec.encode(project.songs),
        ...(project.engine === null ? {} : { engine: project.engine }),
        ...(project.dependencies.length === 0 ? {} : { dependencies: project.dependencies }),
        ...(project.pinned.length === 0 ? {} : { pinned: project.pinned }),
        ...(project.plugins.length === 0 ? {} : { plugins: project.plugins }),
        ...(project.portable === "full" ? {} : { settings: { portable: project.portable } }),
        agentConfiguration: ProjectAgentConfigurationDecoder.encode(project.agentConfiguration),
        ...(project.files.length === 0 ? {} : { files: WorkspaceFileManifestCodec.encode(project.files) }),
        ...(metadata === null ? {} : { metadata }),
      }),
      songs: project.songs.map((song) => ({ id: song.id, score: song.score })),
      plugins: project.pluginSounds.map((sound) => PluginSoundCodec.encode(sound)),
    };
  }

  static fromEntries(entries: ProjectFileEntries, _now?: string): ProjectFile
  {
    try {
      const manifest = ProjectFieldReader.object(JSON.parse(entries.manifestJson) as unknown, MANIFEST_FIELDS);
      const format = ProjectFieldReader.object(manifest["format"], ["id", "version"]);
      const version = format["version"];

      if (format["id"] !== "nodaw/project" || version !== PROJECT_FORMAT_VERSION) {
        throw new DocumentStoreError("schema_error", "unsupported NoDAW project format");
      }

      const identity = ProjectFieldReader.object(manifest["project"], ["id", "name", "createdAt", "updatedAt"]);
      const id = ProjectFieldReader.text(identity["id"], 128);
      const name = ProjectFieldReader.text(identity["name"], 128);

      if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(id) || name.trim().length === 0) {
        throw new DocumentStoreError("schema_error", "invalid project identity");
      }

      const files = WorkspaceFileManifestCodec.decode(manifest["files"]);

      return {
        id: id as ProjectId,
        name,
        createdAt: ProjectFieldReader.text(identity["createdAt"], PROJECT_LIMITS.maxTimestampLength),
        updatedAt: ProjectFieldReader.text(identity["updatedAt"], PROJECT_LIMITS.maxTimestampLength),
        songs: SongManifestCodec.decode(manifest["songs"], entries.songs, files),
        engine: ProjectFileSerializer.readEngine(manifest["engine"]),
        dependencies: ProjectFileSerializer.readDependencies(manifest["dependencies"]),
        pinned: ProjectFileSerializer.readPinned(manifest["pinned"]),
        pluginSounds: ProjectFileSerializer.readPluginSounds(entries.plugins ?? []),
        plugins: PluginManifestCodec.readPlugins(manifest["plugins"]),
        portable: PluginManifestCodec.readPortable(manifest["settings"]),
        agentConfiguration: manifest["agentConfiguration"] === undefined ? ProjectFileFactory.create().agentConfiguration : ProjectAgentConfigurationDecoder.decode(manifest["agentConfiguration"]),
        files,
        metadata: MetadataManifestCodec.decodeProject(manifest["metadata"], files),
      };
    } catch (error) {
      if (error instanceof DocumentStoreError) {
        throw error;
      }

      throw new DocumentStoreError("invalid_archive", error instanceof Error ? error.message : "invalid project manifest");
    }
  }

  static assertRoundTrips(project: ProjectFile, _now?: string): void
  {
    ProjectFileSerializer.fromEntries(ProjectFileSerializer.toEntries(project));
  }

  private static readPluginSounds(entries: readonly ProjectTextAssetRequest[]): ProjectPluginSound[]
  {
    if (entries.length > PROJECT_LIMITS.maxPluginSounds) {
      throw new DocumentStoreError("schema_error", `a project holds at most ${PROJECT_LIMITS.maxPluginSounds} plugin sounds`);
    }

    return entries.map((entry) => PluginSoundCodec.decode(entry));
  }

  private static readEngine(value: unknown): string | null
  {
    if (value === undefined || value === null) {
      return null;
    }

    return ProjectFileSerializer.boundedText(value, PROJECT_LIMITS.maxEngineLength);
  }

  private static lockOrigin(value: unknown): { origin?: "user" }
  {
    if (value === undefined) {
      return {};
    }

    if (value !== "user") {
      throw new DocumentStoreError("schema_error", "invalid dependency origin");
    }

    return { origin: "user" };
  }

  private static readDependencies(value: unknown): ProjectDependencyLock[]
  {
    if (value === undefined) {
      return [];
    }

    return ProjectFieldReader.array(value, PROJECT_LIMITS.maxDependencies).map((entry) => {
      const lock = ProjectFieldReader.object(entry, ["id", "version", "hash", "origin"]);
      const id = ProjectFileSerializer.boundedText(lock["id"], PROJECT_LIMITS.maxDependencyIdLength);

      if (id.startsWith("/") || id.trim() !== id) {
        throw new DocumentStoreError("schema_error", "invalid dependency id");
      }

      return {
        id,
        version: ProjectFileSerializer.boundedText(lock["version"], PROJECT_LIMITS.maxDependencyVersionLength),
        hash: ProjectFileSerializer.boundedText(lock["hash"], PROJECT_LIMITS.maxDependencyHashLength),
        ...ProjectFileSerializer.lockOrigin(lock["origin"]),
      };
    });
  }

  private static readPinned(value: unknown): ProjectPinnedRender[]
  {
    if (value === undefined) {
      return [];
    }

    return ProjectFieldReader.array(value, PROJECT_LIMITS.maxPinnedRenders).map((entry) => {
      const render = ProjectFieldReader.object(entry, ["entry", "scope", "section", "revision", "gen", "engine", "createdAt"]);
      const file = ProjectFileSerializer.boundedText(render["entry"], PROJECT_LIMITS.maxPinnedEntryLength);

      const validFile = file.endsWith(".wav")
        && !file.includes("/")
        && !file.startsWith(".")
        && !file.includes("..")
        && /^[a-zA-Z0-9][a-zA-Z0-9._ -]*$/.test(file);

      const scope = render["scope"];

      if (!validFile || (scope !== "song" && scope !== "section")) {
        throw new DocumentStoreError("schema_error", "invalid pinned render");
      }

      const section = scope === "section" ? ProjectFileSerializer.boundedText(render["section"], PROJECT_LIMITS.maxPinnedSectionLength) : null;

      return {
        entry: file,
        scope,
        section,
        revision: ProjectFieldReader.integer(render["revision"]),
        gen: ProjectFieldReader.integer(render["gen"]),
        engine: ProjectFileSerializer.boundedText(render["engine"], PROJECT_LIMITS.maxEngineLength),
        createdAt: ProjectFileSerializer.boundedText(render["createdAt"], PROJECT_LIMITS.maxTimestampLength),
      };
    });
  }

  private static boundedText(value: unknown, limit: number): string
  {
    const text = ProjectFieldReader.text(value, limit);

    if (text.length === 0 || ProjectFileSerializer.hasControlCharacters(text)) {
      throw new DocumentStoreError("schema_error", "invalid metadata text");
    }

    return text;
  }

  private static hasControlCharacters(text: string): boolean
  {
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;

      if (code < 0x20 || code === 0x7f) {
        return true;
      }
    }

    return false;
  }
}
