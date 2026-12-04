import type { DocumentFingerprint } from "@/Application/Ports/Interfaces/DocumentFingerprint";
import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import type { ProjectAssetsRequest } from "@/Application/Projects/ProjectFiles/Types/ProjectAssetsRequest";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export interface ProjectFilePort
{
  registerKnownProject(path: string): Promise<void>;
  pickOpenProjectFile(): Promise<{ readonly path: string } | null>;
  pickSaveProjectFile(options?: { readonly suggestedName?: string }): Promise<{ readonly path: string } | null>;
  grantAssistantProjectPath(path: string, purpose: "open" | "save"): Promise<{ readonly path: string; readonly exists: boolean }>;
  openProjectFile(path: string): Promise<{
    readonly path: string;
    readonly project: ProjectFile;
    readonly fingerprint: DocumentFingerprint;
    readonly sounds: readonly { readonly name: string; readonly text: string }[];
    readonly samples: readonly ProjectSampleAsset[];
    readonly pluginStates: readonly ProjectSampleAsset[];
  }>;
  saveProjectFile(request: {
    readonly path: string;
    readonly project: ProjectFile;
    readonly revision: number;
    readonly assets?: ProjectAssetsRequest;
    readonly expectedFingerprint: DocumentFingerprint | null;
  }): Promise<{
    readonly path: string;
    readonly revision: number;
    readonly fingerprint: DocumentFingerprint;
    readonly sizeBytes: number;
  }>;
}
