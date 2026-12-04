import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";

import type { AutoMasterReport } from "./AutoMasterReport";
import type { AutoMixDecision } from "./AutoMixDecision";
import type { AutoMixMasking } from "./AutoMixMasking";

export interface AutoMixReport
{
  readonly enabled: boolean;
  readonly profile: string;
  readonly pending: readonly StemAnalysisItem[];
  readonly tracks: readonly AutoMixDecision[];
  readonly residualMasking: readonly AutoMixMasking[];
  readonly master: AutoMasterReport;
}
