import { invoke } from "@tauri-apps/api/core";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { OpenedProjectRecovery } from "@/Application/Ports/Interfaces/OpenedProjectRecovery";
import type { ProjectRecoveryPort } from "@/Application/Ports/Interfaces/ProjectRecoveryPort";
import { ProjectFileSerializer } from "@/Application/Projects/ProjectFiles/Models/ProjectFileSerializer";
import type { ProjectRecoveryMeta } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryMeta";
import type { ProjectId } from "@/Domain/Project/Types/ProjectId";

import type { NativeProjectRecoveryMeta } from "../Interfaces/NativeProjectRecoveryMeta";
import type { ProjectFileWireProject } from "../Interfaces/ProjectFileWireProject";
import { ProjectFileAdapter } from "./ProjectFileAdapter";

export class ProjectRecoveryAdapter
{
  static create(): ProjectRecoveryPort
  {
    return {
      async writeProjectRecovery(input): Promise<void>
      {
        try {
          const entries = ProjectFileSerializer.toEntries(input.project);

          await invoke<void>("project_recovery.write", {
            request: {
              canonicalPath: input.canonicalPath,
              manifest: JSON.parse(entries.manifestJson) as unknown,
              songs: entries.songs,
              persistedRevision: input.persistedRevision,
              revision: input.revision,
              assets: { sounds: [], samples: [], pinned: [], ...input.assets?.(), plugins: entries.plugins ?? [] },
            },
          });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async openProjectRecovery(projectId): Promise<OpenedProjectRecovery>
      {
        try {
          const opened = await invoke<{
            readonly project: ProjectFileWireProject;
            readonly meta: NativeProjectRecoveryMeta;
          }>("project_recovery.open", { request: { projectId } });

          const project = ProjectFileAdapter.toProjectFile(opened.project);

          return { project, meta: ProjectRecoveryAdapter.meta(opened.meta), sounds: opened.project.sounds, samples: opened.project.samples, pluginStates: opened.project.pluginStates };
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async listProjectRecovery(): Promise<{ readonly records: readonly ProjectRecoveryMeta[]; readonly diagnostics: readonly string[] }>
      {
        try {
          const listed = await invoke<{
            readonly records: readonly NativeProjectRecoveryMeta[];
            readonly diagnostics: readonly string[];
          }>("project_recovery.list", { request: {} });

          return { records: listed.records.map((record) => ProjectRecoveryAdapter.meta(record)), diagnostics: listed.diagnostics };
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async retireProjectRecovery(projectId: ProjectId, persistedRevision: number): Promise<void>
      {
        try {
          await invoke<void>("project_recovery.retire", { request: { projectId, persistedRevision } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async deleteProjectRecovery(projectId: ProjectId): Promise<void>
      {
        try {
          await invoke<void>("project_recovery.delete", { request: { projectId } });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },

      async runProjectRecoveryRetention(): Promise<{ readonly removed: number; readonly remaining: number }>
      {
        try {
          return await invoke<{ readonly removed: number; readonly remaining: number }>("project_recovery.retention", { request: {} });
        } catch (error) {
          throw NativeErrorMapper.fromPayload(error);
        }
      },
    };
  }

  private static meta(raw: NativeProjectRecoveryMeta): ProjectRecoveryMeta
  {
    return { ...raw, canonicalPath: raw.canonicalPath ?? null };
  }
}
