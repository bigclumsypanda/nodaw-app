import type { SongsExportRun } from "@/Views/Models/Song/Interfaces/SongsExportRun";

import type { SongsExportRequest } from "./SongsExportRequest";

export interface SongsExportContextValue
{
  readonly request: SongsExportRequest | null;
  readonly run: SongsExportRun;
  readonly open: (songIds?: readonly string[]) => void;
  readonly close: () => void;
}
