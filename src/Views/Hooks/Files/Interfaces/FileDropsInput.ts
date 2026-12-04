import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import type { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

export interface FileDropsInput
{
  readonly bridge: Pick<NativeBridge, "listenForFileDrops">;
  readonly service: WorkspaceFileService;
  readonly attach: (files: readonly File[]) => Promise<void>;
  readonly library: (path: string) => Promise<void>;
  readonly board: (files: readonly WorkspaceFile[], section: string | null) => void;
  readonly cover: (paths: readonly string[]) => void;
}
