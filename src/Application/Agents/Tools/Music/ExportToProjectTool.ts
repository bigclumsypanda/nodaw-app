import { Base64Bytes } from "@/Shared/Lib/Models/Base64Bytes";

import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import type { MusicToolContext } from "../../Models/MusicToolContext";
import { ProjectFileNames } from "../../Models/ProjectFileNames";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";
import { AddProjectFileTool } from "../Files/AddProjectFileTool";
import { ExportTool } from "./ExportTool";

export class ExportToProjectTool
{
  private static readonly exportProperties = ExportTool.definition.inputSchema["properties"] as Record<string, unknown>;

  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "export_to_project",
    description:
      'Render like export (a section loop, or the whole active song with mode: "song") and keep the audio as a project file instead of returning it; the result gives the file id for read_project_file.',
    inputSchema: AgentToolValidation.objectSchema({
      ...ExportToProjectTool.exportProperties,
      name: { type: "string", description: "File name (default: the song and section)." },
    }),
    validateFields: (input) => {
      const name = input["name"];
      const render = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "name"));

      if (name !== undefined && !AgentToolValidation.nonEmptyString(name)) {
        return "name must be a non-empty string";
      }

      const validation = ExportTool.definition.validate(render);

      return validation.ok ? null : validation.reason;
    },
  });

  static bind(context: MusicToolContext, dependencies: Pick<MusicToolSetDependencies, "projectFiles" | "fileStore">): NoDawBoundTool
  {
    return {
      ...ExportToProjectTool.definition,
      handle: async (input, handler) => {
        const validation = ExportToProjectTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const project = dependencies.projectFiles.current();

        if (project === null || dependencies.fileStore === undefined) {
          return { ok: false, error: "Open a project in NoDAW first: files belong to a project." };
        }

        const song = dependencies.projectFiles.activeSong().name;
        const name = input["name"];
        const render = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "name"));
        const rendered = await ExportTool.render(context, render, handler.signal);

        if (!rendered.ok) {
          return rendered;
        }

        const audio = ExportToProjectTool.audio(rendered);

        if (audio === null) {
          return { ok: false, error: "the render returned no audio" };
        }

        const fallback = render["mode"] === "song" ? song : `${song} ${String(render["section"])}`;
        const requested = typeof name === "string" ? name : fallback;
        const kept = AddProjectFileTool.added(await dependencies.fileStore.add([{ name: ProjectFileNames.withExtension(requested, audio.mediaType), bytes: audio.bytes }], project.id));

        if (!kept.ok) {
          return kept;
        }

        const measured = Object.fromEntries(Object.entries(rendered.data as Record<string, unknown>).filter(([key]) => key !== "audio"));

        return { ok: true, summary: `${rendered.summary ?? "Exported"} Kept as ${kept.summary ?? "a project file"}.`, data: { ...(kept.data as Record<string, unknown>), render: measured } };
      },
    };
  }

  private static audio(outcome: Extract<NoDawToolOutcome, { ok: true }>): { readonly mediaType: string; readonly bytes: Uint8Array } | null
  {
    const audio = (outcome.data as { readonly audio?: { readonly mediaType?: unknown; readonly dataBase64?: unknown } } | undefined)?.audio;

    if (typeof audio?.mediaType !== "string" || typeof audio.dataBase64 !== "string") {
      return null;
    }

    return { mediaType: audio.mediaType, bytes: Base64Bytes.decode(audio.dataBase64) };
  }
}
