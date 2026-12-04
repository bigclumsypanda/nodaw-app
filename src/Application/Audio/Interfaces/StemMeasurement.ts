import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";

export interface StemMeasurement
{
  readonly metrics: StemMetrics;
  readonly fresh: boolean;
}
