import type { DocumentFingerprint } from "@/Application/Ports/Interfaces/DocumentFingerprint";
import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import { ProjectFileSerializer } from "@/Application/Projects/ProjectFiles/Models/ProjectFileSerializer";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { MockNativeBridge } from "../Models/MockNativeBridge";

function fingerprint(bridge: MockNativeBridge, path: string): DocumentFingerprint
{
  bridge.projectFileCounter += 1;

  return {
    modifiedAt: new Date().toISOString(),
    path,
    sha256: `mock-project-${bridge.projectFileCounter}`,
    sizeBytes: 1,
  };
}

export const projectFileMockMethods = {
  registerKnownProject(this: MockNativeBridge, path: string): Promise<void>
  {
    if (!path.toLowerCase().endsWith(".nodaw") || this.projectFiles[path] === undefined) {
      return Promise.reject(new Error("known project must be an existing .nodaw file"));
    }

    this.userSelectedFiles.add(path);

    return Promise.resolve();
  },
  pickOpenProjectFile(this: MockNativeBridge): Promise<{ readonly path: string } | null>
  {
    this.calls.push("pickOpenProjectFile");

    if (this.failWith !== undefined) {
      return Promise.reject(this.failWith);
    }

    return Promise.resolve(this.nextProjectPick);
  },

  pickSaveProjectFile(this: MockNativeBridge): Promise<{ readonly path: string } | null>
  {
    this.calls.push("pickSaveProjectFile");

    if (this.failWith !== undefined) {
      return Promise.reject(this.failWith);
    }

    return Promise.resolve(this.nextProjectPick);
  },

  grantAssistantProjectPath(this: MockNativeBridge): Promise<never>
  {
    this.calls.push("grantAssistantProjectPath");

    return Promise.reject(new Error("project files for the assistant need the desktop app"));
  },

  openProjectFile(this: MockNativeBridge, path: string): Promise<{
    readonly path: string;
    readonly project: ProjectFile;
    readonly fingerprint: DocumentFingerprint;
    readonly sounds: readonly { readonly name: string; readonly text: string }[];
    readonly samples: readonly ProjectSampleAsset[];
    readonly pluginStates: readonly ProjectSampleAsset[];
  }>
  {
    this.calls.push("openProjectFile");

    if (this.failWith !== undefined) {
      return Promise.reject(this.failWith);
    }

    const stored = this.projectFiles[path];

    if (stored === undefined) {
      return Promise.reject(new Error(`no stored project at '${path}'`));
    }

    const restored = ProjectFileSerializer.fromEntries(ProjectFileSerializer.toEntries(stored), stored.updatedAt);
    const print = this.projectFingerprints[path] ?? fingerprint(this, path);
    this.projectFingerprints[path] = print;

    return Promise.resolve({ fingerprint: print, path, project: restored, sounds: [], samples: [], pluginStates: [] });
  },

  saveProjectFile(this: MockNativeBridge, request: {
    readonly path: string;
    readonly project: ProjectFile;
    readonly revision: number;
    readonly expectedFingerprint: DocumentFingerprint | null;
  }): Promise<{
    readonly path: string;
    readonly revision: number;
    readonly fingerprint: DocumentFingerprint;
    readonly sizeBytes: number;
  }>
  {
    this.calls.push("saveProjectFile");

    if (this.failWith !== undefined) {
      return Promise.reject(this.failWith);
    }

    if (this.nextSaveFailure !== null) {
      const failure = this.nextSaveFailure;
      this.nextSaveFailure = null;

      return Promise.reject(failure.error ?? new Error("mock project save failure"));
    }

    const existing = this.projectFingerprints[request.path];

    if (existing !== undefined && request.expectedFingerprint !== null && existing.sha256 !== request.expectedFingerprint.sha256) {
      return Promise.reject(new Error("external conflict: fingerprint mismatch"));
    }

    const restored = ProjectFileSerializer.fromEntries(ProjectFileSerializer.toEntries(request.project), request.project.updatedAt);
    const print = fingerprint(this, request.path);
    this.projectFiles[request.path] = restored;
    this.projectFingerprints[request.path] = print;
    this.files = { ...this.files, [request.path]: "project-container" };

    return Promise.resolve({
      fingerprint: print,
      path: request.path,
      revision: request.revision,
      sizeBytes: JSON.stringify(restored).length,
    });
  },
};
