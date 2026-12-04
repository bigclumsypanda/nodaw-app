import type { DocumentFingerprint } from "@/Application/Ports/Interfaces/DocumentFingerprint";
import type { ProjectFilePort } from "@/Application/Ports/Interfaces/ProjectFilePort";
import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import { ProjectFileSerializer } from "@/Application/Projects/ProjectFiles/Models/ProjectFileSerializer";
import type { ProjectAssetsRequest } from "@/Application/Projects/ProjectFiles/Types/ProjectAssetsRequest";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export class InMemoryProjectFilePort implements ProjectFilePort
{
  private readonly stored = new Map<string, { project: ProjectFile; fingerprint: DocumentFingerprint }>();
  private readonly storedAssets = new Map<string, ProjectAssetsRequest | undefined>();
  private counter = 0;
  nextPickedPath: string | null = "/mem/project.nodaw";
  lastSuggestedName: string | null = null;

  registerKnownProject(path: string): Promise<void>
  {
    if (!this.stored.has(path)) {
      return Promise.reject(new Error(`no stored project at '${path}'`));
    }

    return Promise.resolve();
  }

  pickOpenProjectFile(): Promise<{ readonly path: string } | null>
  {
    return Promise.resolve(this.nextPickedPath === null ? null : { path: this.nextPickedPath });
  }

  grantAssistantProjectPath(path: string, purpose: "open" | "save"): Promise<{ readonly path: string; readonly exists: boolean }>
  {
    const named = purpose === "save" && !path.endsWith(".nodaw") ? `${path}.nodaw` : path;

    if (!named.startsWith("/")) {
      return Promise.reject(new Error(`\`${named}\` is not an absolute path`));
    }

    if (purpose === "open" && !this.stored.has(named)) {
      return Promise.reject(new Error(`no project file at ${named}`));
    }

    return Promise.resolve({ path: named, exists: this.stored.has(named) });
  }

  pickSaveProjectFile(options?: { readonly suggestedName?: string }): Promise<{ readonly path: string } | null>
  {
    this.lastSuggestedName = options?.suggestedName ?? null;

    return Promise.resolve(this.nextPickedPath === null ? null : { path: this.nextPickedPath });
  }

  openProjectFile(path: string): Promise<{
    readonly path: string;
    readonly project: ProjectFile;
    readonly fingerprint: DocumentFingerprint;
    readonly sounds: readonly { readonly name: string; readonly text: string }[];
    readonly samples: readonly ProjectSampleAsset[];
    readonly pluginStates: readonly ProjectSampleAsset[];
  }>
  {
    const entry = this.stored.get(path);

    if (entry === undefined) {
      return Promise.reject(new Error(`no stored project at '${path}'`));
    }

    const sounds = (this.storedAssets.get(path)?.sounds ?? []).map((sound) => ({ name: sound.name, text: sound.text }));

    const samples = (this.storedAssets.get(path)?.samples ?? []).filter((sample) => sample.name.startsWith("reference-") || sample.name.startsWith("gen-"));

    const pluginStates = this.storedAssets.get(path)?.pluginStates ?? [];
    const project = ProjectFileSerializer.fromEntries(ProjectFileSerializer.toEntries(entry.project));

    return Promise.resolve({ fingerprint: entry.fingerprint, path, project, sounds, samples, pluginStates });
  }

  saveProjectFile(request: {
    readonly path: string;
    readonly project: ProjectFile;
    readonly revision: number;
    readonly assets?: ProjectAssetsRequest;
    readonly expectedFingerprint: DocumentFingerprint | null;
  }): Promise<{ readonly path: string; readonly revision: number; readonly fingerprint: DocumentFingerprint; readonly sizeBytes: number }>
  {
    const existing = this.stored.get(request.path);

    if (existing !== undefined && request.expectedFingerprint !== null && existing.fingerprint.sha256 !== request.expectedFingerprint.sha256) {
      return Promise.reject(new Error("external conflict: fingerprint mismatch"));
    }

    this.counter += 1;

    const fingerprint: DocumentFingerprint = {
      modifiedAt: new Date().toISOString(),
      path: request.path,
      sha256: `mem-${this.counter}`,
      sizeBytes: JSON.stringify(request.project).length,
    };

    this.stored.set(request.path, { fingerprint, project: request.project });
    this.storedAssets.set(request.path, request.assets);

    return Promise.resolve({ fingerprint, path: request.path, revision: request.revision, sizeBytes: fingerprint.sizeBytes });
  }

  assetsFor(path: string): ProjectAssetsRequest | undefined
  {
    return this.storedAssets.get(path);
  }

  seed(path: string, project: ProjectFile): void
  {
    this.counter += 1;

    this.stored.set(path, {
      fingerprint: { modifiedAt: new Date().toISOString(), path, sha256: `mem-${this.counter}`, sizeBytes: 1 },
      project,
    });
  }
}
