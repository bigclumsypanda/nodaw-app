import type { RecentDocumentRecord } from "@/Application/Persistence/Interfaces/RecentDocumentRecord";

import type { RecentProjectSummaryState } from "../Types/RecentProjectSummaryState";

export interface RecentProjectCardProps
{
  readonly recent: RecentDocumentRecord;
  readonly summary: RecentProjectSummaryState | undefined;
  readonly disabled: boolean;
  readonly onOpen: (recent: RecentDocumentRecord) => void;
  readonly onRemove: (recent: RecentDocumentRecord) => void;
}
