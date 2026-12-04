import type { SystemMemory } from "./SystemMemory";

export interface AppUsagePort
{
  getMemoryUsage(): Promise<number | null>;
  // Share of all cores, 0–100, since the previous reading; null on the first reading or where the platform does not say.
  getCpuUsage(): Promise<number | null>;
  getSystemMemory(): Promise<SystemMemory | null>;
}
