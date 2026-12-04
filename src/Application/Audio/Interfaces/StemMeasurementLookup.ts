import type { StemMeasurement } from "./StemMeasurement";

export interface StemMeasurementLookup
{
  find(key: string, track: string): StemMeasurement | null;
  failure(key: string): string | null;
}
