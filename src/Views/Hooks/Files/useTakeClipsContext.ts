import { useEffect, useMemo } from "react";

import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { TakeClipsContextValue } from "@/Views/Providers/TakeClips/Interfaces/TakeClipsContextValue";

import type { WorkspaceFilesController } from "./Interfaces/WorkspaceFilesController";

export function useTakeClipsContext(input: {
  readonly workspace: WorkspaceFilesController;
  readonly files: ProjectFileService;
  readonly session: Pick<PlaybackSession, "recompile">;
  readonly show: (view: "content") => void;
}): TakeClipsContextValue
{
  const { workspace, files, session, show } = input;

  useEffect(() => workspace.clips.subscribe(() => void session.recompile()), [session, workspace.clips]);

  return useMemo(() => ({
    clips: workspace.clips,
    takes: workspace.takes,
    cards: workspace.cards,
    files,
    openContent: () => show("content"),
    pickFiles: async () => (await workspace.service.pick())?.added ?? [],
  }), [files, show, workspace]);
}
