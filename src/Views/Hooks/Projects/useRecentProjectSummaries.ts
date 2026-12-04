import { useEffect, useState } from "react";

import type { HomeService } from "@/Application/Home/Interfaces/HomeService";
import type { RecentDocumentRecord } from "@/Application/Persistence/Interfaces/RecentDocumentRecord";
import type { RecentProjectSummaryState } from "@/Views/Models/Home/Types/RecentProjectSummaryState";

export function useRecentProjectSummaries(homeService: HomeService, recents: readonly RecentDocumentRecord[]): ReadonlyMap<string, RecentProjectSummaryState>
{
  const [summaries, setSummaries] = useState<ReadonlyMap<string, RecentProjectSummaryState>>(new Map());

  useEffect(() => {
    let live = true;

    for (const recent of recents) {
      void homeService.summarizeProjectFile(recent.filePath)
        .then((summary): RecentProjectSummaryState => ({ status: "ready", summary }))
        .catch((): RecentProjectSummaryState => ({ status: "unavailable" }))
        .then((state) => {
          if (live) {
            setSummaries((current) => new Map(current).set(recent.documentId, state));
          }
        });
    }

    return () => {
      live = false;
    };
  }, [homeService, recents]);

  return summaries;
}
