import type { TakeAnalysisState } from "@/Application/Projects/Takes/Interfaces/TakeAnalysisState";

export class TakeStatusLabels
{
  static of(state: TakeAnalysisState): { readonly key: string; readonly values: Readonly<Record<string, string | number>>; readonly attention: boolean }
  {
    const status = state.status;

    switch (status.state) {
      case "running":
        return { key: "files.take.running", values: { percent: Math.round(status.fraction * 100) }, attention: false };

      case "ready":
        return { key: "files.take.ready", values: {}, attention: false };

      case "failed":
        return { key: "files.take.failed", values: {}, attention: true };

      case "unavailable":
        return { key: "files.take.unavailable", values: {}, attention: true };

      default:
        return { key: "files.take.queued", values: {}, attention: false };
    }
  }
}
