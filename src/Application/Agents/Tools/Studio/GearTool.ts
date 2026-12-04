import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { GearLibrary } from "@/Application/Gear/Models/GearLibrary";

import { GEAR_TOOL_ACTIONS } from "../../Config/StudioToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class GearTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "gear",
    description:
      "The amp capture (.nam) and cabinet IR (.wav) library's folders. list_folders: the folders it scans and how many captures and IRs it holds. rescan: read them again after files were copied in (into the default folder or an added one). add_folder: add any absolute folder to the library. Assign captures with find_sounds source=amp|cab and set_sound.",
    inputSchema: AgentToolValidation.objectSchema({
      action: { type: "string", enum: [...GEAR_TOOL_ACTIONS] },
      path: { type: "string", description: "add_folder: the folder to add." },
    }, ["action"]),
    validateFields: (input) => {
      const action = input["action"];

      if (typeof action !== "string" || !(GEAR_TOOL_ACTIONS as readonly string[]).includes(action)) {
        return `action must be one of ${GEAR_TOOL_ACTIONS.join(", ")}`;
      }

      if (input["path"] !== undefined && !AgentToolValidation.nonEmptyString(input["path"])) {
        return "path must be a non-empty string";
      }

      return action === "add_folder" && input["path"] === undefined ? "add_folder needs a path" : null;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...GearTool.definition,
      handle: async (input) => {
        const validation = GearTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const library = dependencies.gear?.library;

        if (library === undefined) {
          return { ok: false, error: "The amp and cabinet library needs the NoDAW desktop app; it is not available here." };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          return await GearTool.run({ access, services, library }, input);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async run(context: { readonly access: AssistantFileAccess; readonly services: AssistantFileServices; readonly library: GearLibrary }, input: NoDawToolInput): Promise<NoDawToolOutcome>
  {
    const { access, services, library } = context;

    switch (input["action"]) {
      case "list_folders":
        return GearTool.folders(library, "The amp and cabinet library");

      case "rescan": {
        await library.refresh();
        await access.record(services, "gear", "Scanned the amp and cabinet folders again");

        return GearTool.folders(library, "Scanned again");
      }

      default: {
        const folder = await library.grantFolder(String(input["path"]));

        await access.record(services, "gear", `Added ${folder} to the amp and cabinet library`);

        return GearTool.folders(library, `Added ${folder}`);
      }
    }
  }

  private static folders(library: GearLibrary, lead: string): NoDawToolOutcome
  {
    const snapshot = library.snapshot();
    const amps = snapshot.items.filter((item) => item.kind === "amp").length;
    const cabs = snapshot.items.length - amps;

    return {
      ok: true,
      summary: `${lead}: ${amps} amp captures, ${cabs} cabinet IRs`,
      data: {
        defaultFolder: snapshot.defaultFolder,
        folders: snapshot.folders,
        amps,
        cabs,
        refused: snapshot.refused.slice(0, 20),
        ...(snapshot.error === null ? {} : { error: snapshot.error }),
      },
    };
  }
}
