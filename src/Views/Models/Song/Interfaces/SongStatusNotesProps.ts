import type { ExportActivity } from "../Types/ExportActivity";

export interface SongStatusNotesProps
{
  readonly warning: string | null;
  readonly info: string | null;
  readonly activity: ExportActivity | null;
  readonly onDismissActivity: () => void;
}
