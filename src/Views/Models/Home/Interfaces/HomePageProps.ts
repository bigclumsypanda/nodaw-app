import type { RecentDocumentRecord } from "@/Application/Persistence/Interfaces/RecentDocumentRecord";
import type { ProjectRecoveryOffer } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryOffer";
import type { ProjectId } from "@/Domain/Project/Types/ProjectId";

import type { AppView } from "../../App/Types/AppView";
import type { RecentProjectSummaryState } from "../Types/RecentProjectSummaryState";
import type { HomeOverview } from "./HomeOverview";

export interface HomePageProps
{
  readonly recents: readonly RecentDocumentRecord[];
  readonly summaries: ReadonlyMap<string, RecentProjectSummaryState>;
  readonly recovery: readonly ProjectRecoveryOffer[];
  readonly busy: boolean;
  readonly overview: HomeOverview;
  readonly onNavigate: (view: AppView) => void;
  readonly onCreate: (name: string) => void;
  readonly onOpenPicker: () => void;
  readonly onOpenRecent: (recent: RecentDocumentRecord) => void;
  readonly onRemoveRecent: (recent: RecentDocumentRecord) => void;
  readonly onRestoreRecovery: (projectId: ProjectId) => void;
  readonly onDiscardRecovery: (projectId: ProjectId) => void;
}
