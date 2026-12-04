import { invoke } from "@tauri-apps/api/core";

import { NativeErrorMapper } from "@/Application/Errors/NativeErrorMapper";
import type { AssistantLibraryCandidate, AssistantLocations, AssistantStudioPort } from "@/Application/Ports/Interfaces/AssistantStudioPort";

export class AssistantStudioAdapter
{
  static create(): AssistantStudioPort
  {
    return {
      assistantLocations: (): Promise<AssistantLocations> => AssistantStudioAdapter.call("assistant.locations"),
      assistantLibraryCandidates: (folder): Promise<readonly AssistantLibraryCandidate[]> =>
        AssistantStudioAdapter.call("assistant.library_candidates", { request: folder === undefined ? {} : { folder } }),
    };
  }

  private static async call<T>(command: string, arguments_?: Record<string, unknown>): Promise<T>
  {
    try {
      return await invoke<T>(command, arguments_);
    } catch (error) {
      throw NativeErrorMapper.fromPayload(error);
    }
  }
}
