import { invoke } from "@tauri-apps/api/core";

import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { ProjectFilePort } from "@/Application/Ports/Interfaces/ProjectFilePort";
import { ProjectFileSerializer } from "@/Application/Projects/ProjectFiles/Models/ProjectFileSerializer";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { ProjectFileWireOpen } from "../Interfaces/ProjectFileWireOpen";
import type { ProjectFileWireProject } from "../Interfaces/ProjectFileWireProject";
import type { ProjectFileWireSaved } from "../Interfaces/ProjectFileWireSaved";

export class ProjectFileAdapter
{
  static create(): ProjectFilePort
  {
    return {
      async registerKnownProject(path): Promise<void>
      {
        try {
          await invoke("project_file.register_known", { request: { path } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },
      async pickOpenProjectFile()
      {
        try {
          return await invoke<{ readonly path: string } | null>("project_file.pick_open");
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async pickSaveProjectFile(options?: { readonly suggestedName?: string })
      {
        try {
          return await invoke<{ readonly path: string } | null>("project_file.pick_save", {
            request: { suggestedName: options?.suggestedName ?? null },
          });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async grantAssistantProjectPath(path: string, purpose: "open" | "save")
      {
        try {
          return await invoke<{ readonly path: string; readonly exists: boolean }>("project_file.grant_assistant", { request: { path, purpose } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async openProjectFile(path: string)
      {
        try {
          const opened = await invoke<ProjectFileWireOpen>("project_file.open", {
            request: { path },
          });

          try {
            return {
              fingerprint: opened.fingerprint,
              path: opened.path,
              project: ProjectFileAdapter.toProjectFile(opened.project),
              sounds: opened.project.sounds,
              samples: opened.project.samples,
              pluginStates: opened.project.pluginStates,
            };
          } catch (error) {
            throw new DocumentStoreError("invalid_archive", error instanceof Error ? error.message : String(error));
          }
        } catch (error) {
          if (error instanceof DocumentStoreError) {
            throw error;
          }

          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async saveProjectFile(request)
      {
        try {
          const entries = ProjectFileSerializer.toEntries(request.project);

          return await invoke<ProjectFileWireSaved>("project_file.save", {
            request: {
              expectedFingerprint: request.expectedFingerprint,
              manifest: JSON.parse(entries.manifestJson) as unknown,
              songs: entries.songs,
              assets: { sounds: [], samples: [], pinned: [], ...request.assets, plugins: entries.plugins ?? [] },
              path: request.path,
              revision: request.revision,
            },
          });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },
    };
  }

  static toProjectFile(project: ProjectFileWireProject): ProjectFile
  {
    return ProjectFileSerializer.fromEntries({ manifestJson: JSON.stringify(project.manifest), songs: project.songs, plugins: project.plugins });
  }
}
