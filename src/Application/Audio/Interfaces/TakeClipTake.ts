import type { CleanVocalRegion } from "@/Application/Audio/Types/CleanVocalRegion";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { TakeMetadata } from "@/Domain/Music/Takes/Interfaces/TakeMetadata";

export interface TakeClipTake
{
  readonly sha256: string;
  readonly name: string;
  readonly analysis: SongAnalysis | null;
  readonly analysed?: boolean;
  readonly metadata: TakeMetadata | null;
  readonly stems: Readonly<Record<string, string>>;
  readonly clean: readonly CleanVocalRegion[];
}
