import type { MusicAnalysisStatus } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

export interface TakeAnalysisState
{
  readonly sha256: string;
  readonly status: MusicAnalysisStatus;
  readonly etaSeconds: number | null;
}
