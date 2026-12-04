import { WORKSPACE_FILE_TYPES } from "@/Domain/Project/Config/WorkspaceFileConfig";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

import { MCP_FILE_MAX_BYTES } from "../../Config/ProjectFileToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import { DataUri } from "../../Models/DataUri";
import { ProjectFileNames } from "../../Models/ProjectFileNames";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class AddProjectFileTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "add_project_file",
    description:
      `Add an audio take (MP3, WAV, FLAC, Ogg), picture or document to the project's files: by path on NoDAW's computer (a file you downloaded or the user has), or inline as a data: URI up to ${
        MCP_FILE_MAX_BYTES / (1024 * 1024)
      } MB. The result gives the file id for read_project_file; the same bytes again return the file already there.`,
    inputSchema: AgentToolValidation.objectSchema({
      path: { type: "string", description: "Absolute path of the file on the computer NoDAW runs on (audio up to 64 MB, other files 32 MB). Prefer it to data whenever the file is on that computer." },
      name: { type: "string", description: "With data: the file name with its extension, e.g. reference.wav." },
      data: {
        type: "string",
        description: "The file as data:<type>;base64,<bytes>, when NoDAW cannot read it by path (another computer). Links are refused.",
        "x-mcp-file": { accept: WORKSPACE_FILE_TYPES.map((type) => type.mediaType), maxSize: MCP_FILE_MAX_BYTES },
      },
    }),
    validateFields: (input) => {
      if ((typeof input["data"] === "string") === (typeof input["path"] === "string")) {
        return "give the file as path (on NoDAW's computer) or as data (a data: URI), one of them";
      }

      if (input["path"] !== undefined && !AgentToolValidation.nonEmptyString(input["path"])) {
        return "path must be a non-empty string";
      }

      return input["name"] === undefined || AgentToolValidation.nonEmptyString(input["name"]) ? null : "name must be a non-empty string";
    },
  });

  static bind(dependencies: Pick<MusicToolSetDependencies, "projectFiles" | "fileStore" | "assistantFiles">): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...AddProjectFileTool.definition,
      handle: async (input) => {
        const validation = AddProjectFileTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const project = dependencies.projectFiles.current();

        if (project === null || dependencies.fileStore === undefined) {
          return { ok: false, error: "Open a project in NoDAW first: files belong to a project." };
        }

        if (typeof input["path"] === "string") {
          return AddProjectFileTool.byPath(access, dependencies.fileStore, input["path"], project.id);
        }

        const decoded = DataUri.decode(String(input["data"]), MCP_FILE_MAX_BYTES);

        if (!decoded.ok) {
          return { ok: false, error: decoded.error };
        }

        const name = ProjectFileNames.withExtension(typeof input["name"] === "string" ? input["name"] : decoded.name, decoded.mediaType);

        return AddProjectFileTool.added(await dependencies.fileStore.add([{ name, bytes: decoded.bytes }], project.id));
      },
    };
  }

  private static async byPath(access: AssistantFileAccess, store: NonNullable<MusicToolSetDependencies["fileStore"]>, path: string, project: string): Promise<NoDawToolOutcome>
  {
    const services = await access.open();

    if (typeof services === "string") {
      return { ok: false, error: `${services} Send the file as data instead.` };
    }

    try {
      const outcome = AddProjectFileTool.added(await store.addNamed([path], project));

      if (outcome.ok) {
        await access.record(services, "add_project_file", `Added ${path} to the project's files`);
      }

      return outcome;
    } catch (error) {
      return { ok: false, error: AssistantFileAccess.failure(error) };
    }
  }

  static added(result: { readonly added: readonly WorkspaceFile[]; readonly rejected: readonly string[] }): NoDawToolOutcome
  {
    const file = result.added[0];

    if (file === undefined) {
      return { ok: false, error: result.rejected.length > 0 ? result.rejected.join("; ") : "Another project was opened in NoDAW meanwhile; nothing was added. Call again on the project you mean." };
    }

    return { ok: true, summary: `Project file ${file.id}: ${file.name}`, data: { file: { id: file.id, name: file.name, mediaType: file.mediaType, sizeBytes: file.sizeBytes } } };
  }
}
