import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class SaveProjectTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "save_project",
    description:
      "Save the open project. Without path: into its own file (a new project has none yet). With path: as a .nodaw file at that absolute path (.nodaw is added, the folder created); the project lives there from then on. An existing file is replaced only with overwrite: true, which you set only when the user asked.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      path: { type: "string", description: "Absolute path of the .nodaw file to save as." },
      overwrite: { type: "boolean", description: "Replace a file that is already there (only when the user asked)." },
    }, []),
    validateFields: (input) => {
      if (input["path"] !== undefined && !AgentToolValidation.nonEmptyString(input["path"])) {
        return "path must be a non-empty string";
      }

      return input["overwrite"] !== undefined && typeof input["overwrite"] !== "boolean" ? "overwrite must be a boolean" : null;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...SaveProjectTool.definition,
      handle: async (input) => {
        const validation = SaveProjectTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const project = dependencies.projectFiles.current();

        if (project === null) {
          return { ok: false, error: "No project is open." };
        }

        if (input["path"] === undefined) {
          return SaveProjectTool.saveInPlace(dependencies);
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          return await SaveProjectTool.saveAs(dependencies, input, (path) => access.record(services, "save_project", `Saved the project as ${path}`));
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async saveInPlace(dependencies: MusicToolSetDependencies): Promise<NoDawToolOutcome>
  {
    const path = dependencies.projectFiles.canonicalPath();

    if (path === null) {
      return { ok: false, error: "This project has no file yet: give an absolute path for its .nodaw file." };
    }

    try {
      await dependencies.projectFiles.saveProject();
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    return { ok: true, summary: `Saved "${dependencies.projectFiles.get().name}" to ${path}`, data: { path } };
  }

  private static async saveAs(dependencies: MusicToolSetDependencies, input: NoDawToolInput, recordSaved: (path: string) => Promise<void>): Promise<NoDawToolOutcome>
  {
    const actions = dependencies.projectFileActions;

    if (actions === undefined) {
      return { ok: false, error: "Saving a project as a file needs the NoDAW desktop app." };
    }

    const admitted = await actions.admit(String(input["path"]), "save");
    const ownFile = admitted.path === dependencies.projectFiles.canonicalPath();

    if (admitted.exists && !ownFile && input["overwrite"] !== true) {
      return { ok: false, error: `${admitted.path} already exists. Pick another name, or set overwrite: true if the user asked to replace it.` };
    }

    const saved = await dependencies.projectFiles.saveProjectAs(admitted.path);

    if (!saved) {
      return { ok: false, error: "The project changed while it was being saved; nothing was written." };
    }

    await recordSaved(admitted.path);

    return { ok: true, summary: `Saved "${dependencies.projectFiles.get().name}" as ${admitted.path}`, data: { path: admitted.path } };
  }
}
