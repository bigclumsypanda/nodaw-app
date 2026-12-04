import type { RecentDocumentRecord } from "@/Application/Persistence/Interfaces/RecentDocumentRecord";
import type { PersistenceStatus } from "@/Application/Projects/ProjectFiles/Types/PersistenceStatus";
import type { ProjectRecoveryOffer } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryOffer";

import type { AppTitleBarSongs } from "./AppTitleBarSongs";

export interface AppTitleBarProject
{
  readonly name: string;
  readonly status: PersistenceStatus;
  readonly busy: boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onSave: () => void;
  readonly onSaveAs: () => void;
  readonly onClose: () => void;
  readonly recents: readonly RecentDocumentRecord[];
  readonly unsaved: readonly ProjectRecoveryOffer[];
  readonly onOpenRecent: (recent: RecentDocumentRecord) => void;
  readonly onRestore: (projectId: ProjectRecoveryOffer["meta"]["projectId"]) => void;
  readonly onMenuOpen: () => void;
  readonly songs: AppTitleBarSongs;
}
