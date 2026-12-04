import type { AnalysisPort, ListenAnalysisRequest, ListenAnalysisResult } from "@/Application/Ports/Interfaces/AnalysisPort";

import { LISTEN_CACHE_LIMIT } from "../Config/ListenPerceptionConfig";

export class ListenAnalysisCache
{
  private static readonly ports = new WeakMap<AnalysisPort, Map<string, ListenAnalysisResult>>();

  static key(request: ListenAnalysisRequest, input: { readonly planHash: string; readonly perceptionModel: string | null }): string
  {
    const describe = request.describe ?? null;

    return JSON.stringify([
      input.planHash,
      request.fromFrame,
      request.toFrame,
      request.preRollFrames ?? 0,
      request.periodFrames ?? null,
      request.spectrogramWidth ?? null,
      request.spectrogramHeight ?? null,
      describe,
      describe === null ? null : input.perceptionModel,
    ]);
  }

  static get(port: AnalysisPort, key: string): ListenAnalysisResult | null
  {
    const results = ListenAnalysisCache.results(port);
    const result = results.get(key);

    if (result === undefined) {
      return null;
    }

    results.delete(key);
    results.set(key, result);

    return result;
  }

  static set(port: AnalysisPort, key: string, result: ListenAnalysisResult): void
  {
    const results = ListenAnalysisCache.results(port);

    results.delete(key);
    results.set(key, result);

    if (results.size > LISTEN_CACHE_LIMIT) {
      const oldest = results.keys().next().value;

      if (oldest !== undefined) {
        results.delete(oldest);
      }
    }
  }

  private static results(port: AnalysisPort): Map<string, ListenAnalysisResult>
  {
    let results = ListenAnalysisCache.ports.get(port);

    if (results === undefined) {
      results = new Map();
      ListenAnalysisCache.ports.set(port, results);
    }

    return results;
  }
}
