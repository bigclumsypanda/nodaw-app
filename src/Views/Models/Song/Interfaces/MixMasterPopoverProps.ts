import type { AutoMasterReport } from "@/Application/Audio/Interfaces/AutoMasterReport";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { MixReferenceControls } from "./MixReferenceControls";

export interface MixMasterPopoverProps
{
  readonly master: AutoMasterReport;
  readonly onApply: (commands: readonly ScoreCommand[]) => void;
  readonly reference: MixReferenceControls | null;
}
