import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import { STRING } from "../../Config/ToolSchemaFragments";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class ReadProjectFileTool
{
  static readonly definition = AgentToolValidation.defineReadTool({
    name: "read_project_file",
    description:
      "Read one of the project's files (the Files panel). A picture comes back as an image, a document as text, an audio take as its card: tempo, key, form, chords, lyrics and a score sketch (waits while the take is analyzed). Long files come in parts — pass `part` for the next; a take's later parts hold each section's exact notes. `name` is a file's name or id from the turn context.",
    inputSchema: AgentToolValidation.objectSchema({ name: STRING, part: { type: "integer", minimum: 1 } }, ["name"]),
    validateFields: (input) => {
      if (!AgentToolValidation.nonEmptyString(input["name"])) {
        return "name must be a file name or id from the turn context";
      }

      const part = input["part"];

      return part === undefined || (Number.isInteger(part) && Number(part) >= 1) ? null : "part must be a whole number from 1";
    },
  });

  static bind(dependencies: Pick<MusicToolSetDependencies, "projectFiles" | "workspaceFiles">): NoDawBoundTool
  {
    return {
      ...ReadProjectFileTool.definition,
      handle: async (input, context) => {
        const validation = ReadProjectFileTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        return ReadProjectFileTool.read(dependencies, { reference: String(input["name"]), part: typeof input["part"] === "number" ? input["part"] : 1, signal: context.signal });
      },
    };
  }

  private static async read(
    dependencies: Pick<MusicToolSetDependencies, "projectFiles" | "workspaceFiles">,
    request: { readonly reference: string; readonly part: number; readonly signal: AbortSignal | undefined },
  ): Promise<NoDawToolOutcome>
  {
    const { reference, part, signal } = request;
    const project = dependencies.projectFiles.current();
    const reader = dependencies.workspaceFiles;

    if (project === null || reader === undefined) {
      return { ok: false, error: "No project files can be read here." };
    }

    const file = WorkspaceFiles.resolve(project, reference);

    if (file === undefined) {
      const names = project.files.map((entry) => entry.name);

      return { ok: false, error: names.length === 0 ? "The project has no files." : `No file '${reference}' in the project. Files: ${names.join(", ")}.` };
    }

    try {
      const reading = await reader.read(file, part, signal);
      const details = { id: file.id, name: file.name, type: file.mediaType, sizeBytes: file.sizeBytes };

      if (reading.kind === "image") {
        const size = reading.width === null || reading.height === null ? "" : ` (${reading.width}×${reading.height})`;

        return {
          ok: true,
          summary: `Picture ${file.name}${size}.`,
          data: { ...details, width: reading.width, height: reading.height, image: { mediaType: reading.mediaType, dataBase64: reading.dataBase64 } },
        };
      }

      const more = reading.part < reading.parts ? ` Read part ${reading.part + 1} next.` : "";

      if (reading.kind === "take") {
        return {
          ok: true,
          summary: `Audio take ${file.name}, ${reading.part === 1 ? "card" : "the card's More line says what this part holds"}: part ${reading.part} of ${reading.parts}.${more}`,
          data: { ...details, part: reading.part, parts: reading.parts, text: reading.text },
        };
      }

      return { ok: true, summary: `Document ${file.name}, part ${reading.part} of ${reading.parts}.${more}`, data: { ...details, part: reading.part, parts: reading.parts, text: reading.text } };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
