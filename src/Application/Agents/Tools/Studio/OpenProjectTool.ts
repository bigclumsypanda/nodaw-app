import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class OpenProjectTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "open_project",
    description:
      "Open a NoDAW project file (.nodaw) by its absolute path; it replaces the open project, and every later tool works on it. Refused while the open project has unsaved changes: save it first with save_project, or ask the user.",
    inputSchema: AgentToolValidation.objectSchema({
      path: { type: "string", description: "Absolute path of the .nodaw file." },
    }, ["path"]),
    validateFields: (input) => (AgentToolValidation.nonEmptyString(input["path"]) ? null : "path must be a non-empty string"),
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...OpenProjectTool.definition,
      handle: async (input) => {
        const validation = OpenProjectTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const actions = dependencies.projectFileActions;

        if (actions === undefined) {
          return { ok: false, error: "Opening projects needs the NoDAW desktop app." };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        const unsaved = OpenProjectTool.unsavedWork(dependencies);

        if (unsaved !== null) {
          return { ok: false, error: unsaved };
        }

        try {
          const admitted = await actions.admit(String(input["path"]), "open");

          await actions.open(admitted.path);
          await access.record(services, "open_project", `Opened ${admitted.path}`);

          return OpenProjectTool.opened(dependencies, admitted.path);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  static unsavedWork(dependencies: MusicToolSetDependencies): string | null
  {
    const current = dependencies.projectFiles.current();

    if (current === null || dependencies.projectFiles.status() === "saved") {
      return null;
    }

    return `The open project "${current.name}" has unsaved changes. Save it first with save_project (with a path when it has no file yet), or ask the user what to do with it.`;
  }

  private static opened(dependencies: MusicToolSetDependencies, path: string): NoDawToolOutcome
  {
    const project = dependencies.projectFiles.get();
    const active = dependencies.projectFiles.currentSong();

    return {
      ok: true,
      summary: `Opened "${project.name}" (${project.songs.length} songs) from ${path}`,
      data: {
        path,
        project: project.name,
        songs: project.songs.map((song) => ({ id: song.id, name: song.name })),
        ...(active === null ? {} : { activeSong: active.id }),
      },
    };
  }
}
