import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";
import type { NotificationsContextValue } from "@/Views/Providers/Notifications/Interfaces/NotificationsContextValue";

export interface SoundEffectActionsInput
{
  readonly library: SoundEffectLibrary;
  readonly files: ProjectFileService;
  readonly analysis?: Pick<AnalysisPort, "exportSfxVariants">;
  readonly content: () => ContentLookup;
  readonly onMention: (reference: string) => void;
  readonly onShowSong: () => void;
  readonly notify: NotificationsContextValue["notify"];
}
