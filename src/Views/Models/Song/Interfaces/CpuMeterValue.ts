export interface CpuMeterValue
{
  readonly value: number;
  readonly peak: number;
  readonly level: "ok" | "warning" | "critical";
}
