import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";

export interface PackDownloadStatusProps
{
  readonly id: string;
  readonly progress: ContentProgress | null;
}
