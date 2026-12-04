import type { SongsExportStep } from "@/Application/Songs/Types/SongsExportStep";

export class SongsExportProgressModel
{
  private static readonly SPANS = { mix: [0, 0.15], render: [0.15, 0.6], match: [0.6, 0.7], write: [0.7, 1], done: [0.7, 1] } as const;

  static percent(step: SongsExportStep): number
  {
    const [from, to] = SongsExportProgressModel.SPANS[step.phase];
    const songs = Math.max(1, step.total);
    const rendered = step.phase === "render" ? (step.fraction ?? 0) : 0;
    const within = step.phase === "done" ? step.index + 1 : step.index + rendered;

    return Math.round((from + ((to - from) * within) / songs) * 100);
  }

  static label(step: SongsExportStep): string
  {
    return `songsExport.step.${step.phase}`;
  }
}
