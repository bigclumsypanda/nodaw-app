import fs from "node:fs";

import type { StemMeasurement } from "@/Application/Audio/Interfaces/StemMeasurement";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";

export class BenchStemMeasurements implements StemMeasurementLookup
{
  private readonly entries: ReadonlyMap<string, { readonly metrics: StemMetrics | null; readonly error: string | null }>;

  constructor(file: string | null)
  {
    const parsed: unknown = file === null ? {} : JSON.parse(fs.readFileSync(file, "utf8"));

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error(`${file}: expected an object of stem measurements`);
    }

    this.entries = new Map(Object.entries(parsed as Record<string, { metrics: StemMetrics | null; error: string | null }>));
  }

  find(key: string): StemMeasurement | null
  {
    const metrics = this.entries.get(key)?.metrics ?? null;

    return metrics === null ? null : { metrics, fresh: true };
  }

  failure(key: string): string | null
  {
    return this.entries.get(key)?.error ?? null;
  }
}
