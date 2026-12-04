import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";

export interface StemMeasurementJob
{
  readonly batch: readonly StemAnalysisItem[];
  readonly channel: string | null;
  readonly epoch: number;
  started: boolean;
  superseded: boolean;
  readonly dropped: Set<string>;
}
