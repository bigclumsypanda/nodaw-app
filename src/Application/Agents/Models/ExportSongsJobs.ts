import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";

import type { ExportSongsJob } from "../Types/ExportSongsJob";
import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";

export class ExportSongsJobs
{
  private static readonly jobs = new Map<string, ExportSongsJob>();

  static start(total: number, run: (signal: AbortSignal, onStep: (step: SongsExportStep) => void) => Promise<NoDawToolOutcome>): string
  {
    const id = crypto.randomUUID();
    const controller = new AbortController();

    const job: ExportSongsJob = {
      id,
      total,
      controller,
      step: null,
      done: Promise.resolve().then(() =>
        run(controller.signal, (step) => {
          job.step = step;
        })
      ),
    };

    ExportSongsJobs.jobs.set(id, job);

    return id;
  }

  static async wait(id: string, waitMs: number, signal: AbortSignal | undefined): Promise<NoDawToolOutcome>
  {
    const job = ExportSongsJobs.jobs.get(id);

    if (job === undefined) {
      return { ok: false, error: `no export job \`${id}\`; it finished and was reported already, or NoDAW restarted` };
    }

    const outcome = await ExportSongsJobs.race(job, waitMs, signal);

    if (outcome === "canceled") {
      job.controller.abort(new Error("the export was canceled"));
      ExportSongsJobs.jobs.delete(id);

      return { ok: false, error: "the export was canceled" };
    }

    if (outcome === "waiting") {
      return ExportSongsJobs.running(job);
    }

    ExportSongsJobs.jobs.delete(id);

    return outcome;
  }

  private static race(job: ExportSongsJob, waitMs: number, signal: AbortSignal | undefined): Promise<NoDawToolOutcome | "waiting" | "canceled">
  {
    if (signal?.aborted === true) {
      return Promise.resolve("canceled");
    }

    return new Promise((resolve) => {
      const timer = setTimeout(() => finish("waiting"), waitMs);
      const cancel = (): void => finish("canceled");

      const finish = (value: NoDawToolOutcome | "waiting" | "canceled"): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        resolve(value);
      };

      signal?.addEventListener("abort", cancel, { once: true });
      job.done.then(finish, (error: unknown) => finish({ ok: false, error: error instanceof Error ? error.message : "the export failed" }));
    });
  }

  private static running(job: ExportSongsJob): NoDawToolOutcome
  {
    const step = job.step;
    const where = step === null ? "starting" : `${step.phase} ${step.index + 1}/${step.total} ${step.song}`.trim();

    return {
      ok: true,
      summary: `Still exporting ${job.total} song${job.total === 1 ? "" : "s"} (${where}); call export_songs with job "${job.id}" to wait for the files.`,
      data: { job: job.id, running: true, step },
    };
  }
}
