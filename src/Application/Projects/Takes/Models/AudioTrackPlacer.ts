import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import type { ProjectFileService } from "../../ProjectFiles/Models/ProjectFileService";
import { TakeAudioTrack } from "./TakeAudioTrack";

export class AudioTrackPlacer
{
  static place(files: ProjectFileService, audio: readonly WorkspaceFile[], section: string | null): { readonly tracks: readonly string[]; readonly error: string | null }
  {
    const tracks: string[] = [];

    if (files.editLock.state().locked) {
      return { tracks, error: "locked" };
    }

    for (const file of audio.filter((candidate) => WorkspaceFiles.isAudio(candidate))) {
      const score = ScoreParser.parse({ text: files.currentSong()?.score ?? "" });
      const target = section !== null && score.form.some((entry) => entry.section === section) ? section : score.form[0]?.section;

      if (target === undefined) {
        return { tracks, error: "no-section" };
      }

      const commands = TakeAudioTrack.commands(score, file, { stem: "original", section: target, params: { warp: "off" } });
      const outcome = files.applyScoreTransaction(commands, { source: "user" });

      if (!outcome.ok) {
        return { tracks, error: outcome.error };
      }

      const made = commands.find((command) => command.kind === "setTrack");

      tracks.push(made?.kind === "setTrack" ? made.track : file.name);
    }

    return { tracks, error: null };
  }
}
