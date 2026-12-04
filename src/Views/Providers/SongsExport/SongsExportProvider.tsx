import { useMemo, useState } from "react";

import { useSongsExportRun } from "@/Views/Hooks/Song/useSongsExportRun";

import type { SongsExportProviderProps } from "./Interfaces/SongsExportProviderProps";
import type { SongsExportRequest } from "./Interfaces/SongsExportRequest";
import { SongsExportContext } from "./songs-export-context";

export function SongsExportProvider({ exporter, projectId, onShow, children }: SongsExportProviderProps)
{
  const run = useSongsExportRun(exporter);
  const [request, setRequest] = useState<SongsExportRequest | null>(null);
  const [project, setProject] = useState(projectId);

  if (project !== projectId) {
    setProject(projectId);
    setRequest(null);
  }

  const { clear } = run;

  const value = useMemo(() => ({
    request,
    run,
    open: (songIds?: readonly string[]) => {
      clear();
      setRequest((current) => ({ key: (current?.key ?? 0) + 1, songIds: songIds ?? null }));
      onShow("songs");
    },
    close: () => setRequest(null),
  }), [clear, onShow, request, run]);

  return <SongsExportContext.Provider value={value}>{children}</SongsExportContext.Provider>;
}
