import type { StudioState } from "@/Application/Audio/Interfaces/StudioState";
import { StudioReadiness } from "@/Application/Audio/Models/StudioReadiness";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

import { STUDIO_AUDIO_TOOLS, STUDIO_AUDIO_WAIT_MS, STUDIO_EDIT_TOOLS, STUDIO_EDIT_WAIT_MS, STUDIO_SONG_EDIT_ACTIONS } from "../Config/StudioReadinessConfig";
import type { NoDawBoundTool } from "../Interfaces/NoDawBoundTool";
import type { NoDawToolInput } from "../Types/NoDawToolInput";

export class StudioReadinessGate
{
  static wrap(tools: readonly NoDawBoundTool[], studio: StudioReadiness | undefined, projectFiles: Pick<ProjectFileService, "current" | "currentSong">): readonly NoDawBoundTool[]
  {
    if (studio === undefined) {
      return tools;
    }

    const expected = (): string | null => StudioReadinessGate.activeSong(projectFiles);

    return tools.map((tool) => ({
      ...tool,
      handle: async (input, context) => {
        const kind = StudioReadinessGate.kind(tool.name, input);

        if (kind === "audio") {
          await studio.whenReady(expected, STUDIO_AUDIO_WAIT_MS, context.signal);
        }

        if (kind === "edit") {
          const state = await studio.whenReady(expected, STUDIO_EDIT_WAIT_MS, context.signal);

          if (state.phase === "tracks") {
            studio.playLive();
          } else if (state.phase !== "ready" && context.signal?.aborted !== true) {
            return { ok: false, error: `${StudioReadinessGate.describe(state)}; nothing was changed. Call the tool again in a few seconds.` };
          }
        }

        return tool.handle(input, context);
      },
    }));
  }

  static activeSong(projectFiles: Pick<ProjectFileService, "current" | "currentSong">): string | null
  {
    const project = projectFiles.current();
    const song = projectFiles.currentSong();

    return project === null || song === null ? null : StudioReadiness.songKey(project.id, song.id);
  }

  static note(studio: StudioReadiness | undefined, projectFiles: Pick<ProjectFileService, "current" | "currentSong">): string | null
  {
    const state = studio?.state(StudioReadinessGate.activeSong(projectFiles));

    return state === undefined || state.phase === "ready" ? null : `${StudioReadinessGate.describe(state)}: edits and renders wait for it.`;
  }

  static describe(state: StudioState): string
  {
    switch (state.phase) {
      case "song":
        return "NoDAW is still loading the song into the engine";

      case "plugins":
        return `NoDAW is still starting the song's plugins (${state.done} of ${state.total} ready)`;

      case "tracks":
        return `NoDAW is still preparing the song's tracks (${state.done} of ${state.total} prepared)`;

      default:
        return "NoDAW is ready";
    }
  }

  private static kind(name: string, input: NoDawToolInput): "edit" | "audio" | "read"
  {
    if (STUDIO_EDIT_TOOLS.has(name)) {
      return "edit";
    }

    if (name === "songs") {
      const action = input["action"];

      return typeof action === "string" && STUDIO_SONG_EDIT_ACTIONS.has(action) ? "edit" : "read";
    }

    return STUDIO_AUDIO_TOOLS.has(name) ? "audio" : "read";
  }
}
