import { useMemo } from "react";

import type { MusicAnalysisPort } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAudioTrack } from "@/Application/Projects/Takes/Models/TakeAudioTrack";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { WorkspaceTakeServices } from "@/Views/Models/Files/Interfaces/WorkspaceTakeServices";
import type { SongCommands } from "@/Views/Models/Song/Interfaces/SongCommands";

import type { WorkspaceFilesController } from "./Interfaces/WorkspaceFilesController";

export function useWorkspaceTakeServices(input: {
  readonly workspace: WorkspaceFilesController;
  readonly audio: Pick<MusicAnalysisPort, "takePeaks" | "stemAudio">;
  readonly songCommands: SongCommands;
  readonly show: (view: "song" | "content") => void;
  readonly files: ProjectFileService;
}): WorkspaceTakeServices
{
  const { workspace, audio, songCommands, show, files } = input;

  return useMemo((): WorkspaceTakeServices => ({
    analyses: workspace.takes,
    cards: workspace.cards,
    audio,
    readBytes: (file) => workspace.service.read(file),
    onNewSong: (name, score) => {
      if (!songCommands.fromTake(name, score)) {
        return false;
      }

      show("song");

      return true;
    },
    songSections: () => [...new Set(ScoreParser.parse({ text: files.currentSong()?.score ?? "" }).form.map((entry) => entry.section))],
    onUseInSong: (file, clip) => {
      const outcome = files.applyScoreTransaction(TakeAudioTrack.commands(ScoreParser.parse({ text: files.currentSong()?.score ?? "" }), file, clip), { source: "user" });

      if (!outcome.ok) {
        return outcome.error;
      }

      show("song");

      return null;
    },
    onOpenContent: () => show("content"),
  }), [audio, files, show, songCommands, workspace]);
}
