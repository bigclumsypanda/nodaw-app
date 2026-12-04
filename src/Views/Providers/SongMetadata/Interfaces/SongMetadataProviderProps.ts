import type { ReactNode } from "react";

import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import type { SongMetadataService } from "@/Application/Projects/Workspace/Models/SongMetadataService";
import type { CoverDropChannel } from "@/Views/Models/Song/Models/CoverDropChannel";

export interface SongMetadataProviderProps
{
  readonly projectId: string | null;
  readonly service: SongMetadataService;
  readonly port: Pick<WorkspaceFilePort, "coverThumbnail">;
  readonly coverDrops: CoverDropChannel;
  readonly dropping: boolean;
  readonly onShow: (view: "songs" | "settings") => void;
  readonly children: ReactNode;
}
