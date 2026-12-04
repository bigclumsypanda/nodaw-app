import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { SoundGenerationPort } from "@/Application/Ports/Interfaces/SoundGenerationPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export interface SoundEffectsPageProps
{
  readonly library: SoundEffectLibrary;
  readonly files: ProjectFileService;
  readonly session: Pick<PlaybackSession, "previewPlan" | "endPreview">;
  readonly analysis?: Pick<AnalysisPort, "exportSfxVariants">;
  readonly generation?: SoundGenerationPort;
  readonly onMention: (reference: string) => void;
  readonly onShowSong: () => void;
  readonly onOpenContent: () => void;
}
