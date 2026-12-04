import { invoke } from "@tauri-apps/api/core";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { PickedWorkspaceFiles } from "@/Application/Ports/Interfaces/PickedWorkspaceFiles";
import type { StoredWorkspaceFile } from "@/Application/Ports/Interfaces/StoredWorkspaceFile";
import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";

import { BinaryPayload } from "../Models/BinaryPayload";

export class WorkspaceFilesAdapter
{
  static create(): WorkspaceFilePort
  {
    return {
      pickWorkspaceFiles: () => WorkspaceFilesAdapter.call<PickedWorkspaceFiles | null>("workspace_files.pick"),

      importDroppedWorkspaceFiles: (paths) => WorkspaceFilesAdapter.call<PickedWorkspaceFiles>("workspace_files.import_dropped", { request: { paths } }),

      importNamedWorkspaceFiles: (paths) => WorkspaceFilesAdapter.call<PickedWorkspaceFiles>("workspace_files.import_path", { request: { paths } }),

      importWorkspaceFile: (name, bytes) => WorkspaceFilesAdapter.call<StoredWorkspaceFile>("workspace_files.import", { request: { name, dataBase64: BinaryPayload.toBase64(bytes) } }),

      async readWorkspaceFile(sha256)
      {
        const read = await WorkspaceFilesAdapter.call<{ readonly dataBase64: string }>("workspace_files.read", { request: { sha256 } });

        return BinaryPayload.fromBase64(read.dataBase64);
      },

      async exportWorkspaceFile(sha256, name)
      {
        return (await WorkspaceFilesAdapter.call<unknown>("workspace_files.export", { request: { sha256, name } })) !== null;
      },

      pickCoverPicture: () => WorkspaceFilesAdapter.call<StoredWorkspaceFile | null>("covers.pick"),

      async coverThumbnail(sha256, edge)
      {
        const thumbnail = await WorkspaceFilesAdapter.call<{ readonly dataBase64: string; readonly width: number; readonly height: number }>("covers.thumbnail", { request: { sha256, edge } });

        return { bytes: BinaryPayload.fromBase64(thumbnail.dataBase64), mediaType: "image/jpeg", width: thumbnail.width, height: thumbnail.height };
      },
    };
  }

  private static async call<T>(command: string, args?: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, args);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
