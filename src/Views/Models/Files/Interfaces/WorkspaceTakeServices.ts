import type { MusicAnalysisPort } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import type { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import type { TakeAudioTrackInput } from "@/Application/Projects/Takes/Types/TakeAudioTrackInput";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

export interface WorkspaceTakeServices
{
  readonly analyses: TakeAnalyses;
  readonly cards: TakeCardReader;
  readonly audio: Pick<MusicAnalysisPort, "takePeaks" | "stemAudio">;
  readonly readBytes: (file: WorkspaceFile) => Promise<Uint8Array>;
  readonly onNewSong: (name: string, score: string) => boolean;
  readonly songSections: () => readonly string[];
  readonly onUseInSong: (file: WorkspaceFile, clip: TakeAudioTrackInput) => string | null;
  readonly onOpenContent: () => void;
}
