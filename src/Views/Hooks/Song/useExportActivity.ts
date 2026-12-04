import { useEffect, useRef, useState } from "react";

import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import { EXPORT_DONE_VISIBLE_MS } from "@/Views/Models/Song/Config/ExportActivityConfig";
import type { ExportJob } from "@/Views/Models/Song/Interfaces/ExportJob";
import type { ExportActivity } from "@/Views/Models/Song/Types/ExportActivity";

export function useExportActivity(analysis: Pick<AnalysisPort, "listenForExportProgress"> | undefined): {
  readonly activity: ExportActivity | null;
  readonly busy: boolean;
  readonly start: (job: ExportJob) => void;
  readonly dismiss: () => void;
}
{
  const [activity, setActivity] = useState<ExportActivity | null>(null);
  const running = useRef(false);

  useEffect(() => {
    if (activity?.state !== "done") {
      return;
    }

    const timer = window.setTimeout(() => setActivity((current) => (current === activity ? null : current)), EXPORT_DONE_VISIBLE_MS);

    return () => window.clearTimeout(timer);
  }, [activity]);

  const rendering = (): void => {
    setActivity((current) => (current?.state === "running" ? { ...current, phase: "rendering" } : current));
  };

  const follow = async (): Promise<() => void> => {
    if (analysis === undefined) {
      return () => undefined;
    }

    return analysis.listenForExportProgress((progress) => {
      const fraction = progress.total > 0 ? Math.min(1, progress.done / progress.total) : null;

      setActivity((current) => (current?.state === "running" ? { ...current, phase: "rendering", fraction, pass: progress.pass } : current));
    });
  };

  const start = (job: ExportJob): void => {
    if (running.current) {
      return;
    }

    running.current = true;
    setActivity({ state: "running", title: job.title, phase: "mixing", fraction: null, pass: 0, startedAt: Date.now() });

    void (async () => {
      const stop = await follow().catch(() => () => undefined);

      try {
        const message = await job.run(rendering);

        setActivity(message === null ? null : { state: "done", title: job.title, message });
      } catch (error) {
        setActivity({ state: "failed", title: job.title, message: job.failure(error instanceof Error ? error.message : String(error)) });
      } finally {
        stop();
        running.current = false;
      }
    })();
  };

  return { activity, busy: activity?.state === "running", start, dismiss: () => setActivity(null) };
}
