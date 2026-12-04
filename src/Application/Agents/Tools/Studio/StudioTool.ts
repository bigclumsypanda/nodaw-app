import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";

import { STUDIO_TOOL_ACTIONS } from "../../Config/StudioToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import { StudioGuide } from "../../Models/StudioGuide";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class StudioTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "studio",
    description:
      "This computer's studio. guide: how NoDAW finds sounds, what is installed (packs, the user's libraries, plugins, amp captures) and where to put new sample libraries, plugins and amp/cabinet files — read it before you bring sounds. refresh: after files were put there, scan the plugins and amp/cabinet folders again and import every new library in the libraries folder; returns what is new. Then use find_sounds.",
    inputSchema: AgentToolValidation.objectSchema({
      action: { type: "string", enum: [...STUDIO_TOOL_ACTIONS] },
    }, ["action"]),
    validateFields: (input) => {
      const action = input["action"];

      return typeof action === "string" && (STUDIO_TOOL_ACTIONS as readonly string[]).includes(action) ? null : `action must be one of ${STUDIO_TOOL_ACTIONS.join(", ")}`;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...StudioTool.definition,
      handle: async (input, context) => {
        const validation = StudioTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        if (input["action"] === "guide") {
          return { ok: true, summary: await StudioGuide.text(dependencies, context.remote === true) };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          return await StudioTool.refresh(dependencies, access, services);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async refresh(dependencies: MusicToolSetDependencies, access: AssistantFileAccess, services: AssistantFileServices): Promise<NoDawToolOutcome>
  {
    const plugins = (): number => dependencies.plugins?.index.allPlugins().filter((plugin) => dependencies.plugins?.index.offered(plugin.id) === true).length ?? 0;
    const gear = (): number => dependencies.gear?.library.snapshot().items.length ?? 0;
    const before = { plugins: plugins(), gear: gear(), packs: services.content.packs().length };

    await Promise.all([dependencies.plugins?.manager?.refresh(), dependencies.gear?.library.refresh(), services.content.reload()]);

    const imported: string[] = [];
    const failed: { readonly path: string; readonly reason: string }[] = [];

    for (const library of await StudioGuide.newLibraries(dependencies)) {
      try {
        const result = await services.content.importLibrary(library.path);

        imported.push(`${result.pack.name} (${result.pack.instruments.length} instruments, ${result.pack.id})`);
      } catch (error) {
        failed.push({ path: library.path, reason: AssistantFileAccess.failure(error) });
      }
    }

    const found = {
      plugins: plugins() - before.plugins,
      gear: gear() - before.gear,
      packs: services.content.packs().length - before.packs - imported.length,
    };

    const summary = `Refreshed the studio: ${found.plugins} new plugins, ${found.gear} new amp captures and IRs, ${imported.length} libraries imported${
      found.packs > 0 ? `, ${found.packs} new packs` : ""
    }`;

    await access.record(services, "studio", summary);

    return {
      ok: true,
      summary,
      data: {
        newPlugins: found.plugins,
        newGear: found.gear,
        imported,
        ...(failed.length === 0 ? {} : { failed }),
        ...(dependencies.plugins?.manager?.snapshot().error ? { scanError: dependencies.plugins.manager.snapshot().error } : {}),
      },
    };
  }
}
