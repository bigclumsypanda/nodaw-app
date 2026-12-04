import type { ReactNode } from "react";

import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { SoundEffectLibrary } from "@/Application/SoundEffects/Models/SoundEffectLibrary";

export interface TipsProviderProps
{
  readonly files: ProjectFileService;
  readonly soundEffects: SoundEffectLibrary;
  readonly active: boolean;
  readonly focused: boolean;
  readonly onOpenSettings: () => void;
  readonly children: ReactNode;
}
