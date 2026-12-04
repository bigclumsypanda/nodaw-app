import type { ExportActivity } from "../Types/ExportActivity";

export interface ExportProgressBarProps
{
  readonly activity: ExportActivity;
  readonly onDismiss: () => void;
}
