import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import { AgentToolValidation } from "../AgentToolValidation";
import { OpenProjectTool } from "./OpenProjectTool";

export class NewProjectTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "new_project",
    description:
      "Start a new NoDAW project (one empty song) and make it the open one; it replaces the open project, so it is refused while that one has unsaved changes (save_project first, or ask the user). It has no file until save_project with a path.",
    inputSchema: AgentToolValidation.objectSchema({
      name: { type: "string", description: "The project's name, e.g. the album or the brief; default Untitled project." },
    }),
    validateFields: (input) => (input["name"] === undefined || AgentToolValidation.nonEmptyString(input["name"]) ? null : "name must be a non-empty string"),
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...NewProjectTool.definition,
      handle: async (input) => {
        const validation = NewProjectTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const actions = dependencies.projectFileActions;

        if (actions === undefined) {
          return { ok: false, error: "Starting projects needs the NoDAW desktop app." };
        }

        const unsaved = OpenProjectTool.unsavedWork(dependencies);

        if (unsaved !== null) {
          return { ok: false, error: unsaved };
        }

        try {
          await actions.create(typeof input["name"] === "string" ? input["name"].trim() : undefined);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }

        const project = dependencies.projectFiles.get();
        const song = dependencies.projectFiles.currentSong();
        const services = await access.open();

        if (typeof services !== "string") {
          await access.record(services, "new_project", `Started the project "${project.name}"`);
        }

        return {
          ok: true,
          summary: `Started the project "${project.name}" with one empty song; save it with save_project and a path to give it a file.`,
          data: { project: project.name, songs: project.songs.map((entry) => ({ id: entry.id, name: entry.name })), ...(song === null ? {} : { activeSong: song.id }) },
        };
      },
    };
  }
}
