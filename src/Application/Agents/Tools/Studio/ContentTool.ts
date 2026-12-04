import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import { LICENSE_URLS } from "@/Application/Content/Config/LicenseUrls";
import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentLicense, ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

import { CONTENT_LIST_LIMIT, CONTENT_TOOL_ACTIONS } from "../../Config/StudioToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class ContentTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "content",
    description:
      "Content packs (recorded instruments, kits, models) from NoDAW's content index. list: the packs that can be installed or updated, with size and license. install: download and install one by id. update: install a newer build of an installed pack. The result names the pack's license and what crediting it needs. Packs with license terms the user must accept are refused: ask the user to install them on the Content page.",
    hints: { openWorld: true },
    inputSchema: AgentToolValidation.objectSchema({
      action: { type: "string", enum: [...CONTENT_TOOL_ACTIONS] },
      pack: { type: "string", description: "install, update: the pack id from list." },
    }, ["action"]),
    validateFields: (input) => {
      const action = input["action"];

      if (typeof action !== "string" || !(CONTENT_TOOL_ACTIONS as readonly string[]).includes(action)) {
        return `action must be one of ${CONTENT_TOOL_ACTIONS.join(", ")}`;
      }

      if (input["pack"] !== undefined && !AgentToolValidation.nonEmptyString(input["pack"])) {
        return "pack must be a non-empty string";
      }

      return action !== "list" && input["pack"] === undefined ? `${action} needs a pack` : null;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...ContentTool.definition,
      handle: async (input) => {
        const validation = ContentTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          return await ContentTool.run(access, services, input);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async run(access: AssistantFileAccess, services: AssistantFileServices, input: NoDawToolInput): Promise<NoDawToolOutcome>
  {
    const index = await services.content.index();

    if (index === null || index.packs.length === 0) {
      return { ok: false, error: "The content index lists no packs here; packs are installed on the Content page." };
    }

    const installed = new Map(services.content.packs().map((pack) => [pack.id, pack]));

    if (input["action"] === "list") {
      return ContentTool.list(index.packs, installed);
    }

    const pack = index.packs.find((entry) => entry.id === input["pack"]);

    if (pack === undefined) {
      return { ok: false, error: `the content index has no pack \`${String(input["pack"])}\`; content list names them` };
    }

    return ContentTool.install(access, services, { pack, current: installed.get(pack.id) ?? null, update: input["action"] === "update" });
  }

  private static list(packs: readonly ContentIndexPack[], installed: ReadonlyMap<string, ContentPackSummary>): NoDawToolOutcome
  {
    const offered = packs
      .map((pack) => ({ pack, current: installed.get(pack.id) ?? null }))
      .filter(({ pack, current }) => current === null || current.revision !== pack.revision)
      .slice(0, CONTENT_LIST_LIMIT);

    return {
      ok: true,
      summary: `${offered.length} packs to install or update`,
      data: {
        packs: offered.map(({ pack, current }) => ({
          id: pack.id,
          name: pack.name,
          tier: pack.tier,
          summary: pack.summary,
          license: pack.license.id,
          installedMb: Math.round(pack.installedBytes / 1_048_576),
          ...(current === null ? {} : { update: true }),
          ...(pack.acceptance === undefined ? {} : { termsToAccept: true }),
        })),
      },
    };
  }

  private static async install(
    access: AssistantFileAccess,
    services: AssistantFileServices,
    request: { readonly pack: ContentIndexPack; readonly current: ContentPackSummary | null; readonly update: boolean },
  ): Promise<NoDawToolOutcome>
  {
    const { pack, current } = request;

    if (current !== null && current.revision === pack.revision) {
      return { ok: true, summary: `${pack.name} is installed and up to date`, data: { pack: pack.id, installed: true } };
    }

    if (request.update && current === null) {
      return { ok: false, error: `${pack.name} is not installed; use install` };
    }

    if (pack.acceptance !== undefined) {
      return {
        ok: false,
        error: `${pack.name} comes with license terms the user must accept (${pack.acceptance.summary}). Ask the user to install it on the Content page, where the terms are shown.`,
      };
    }

    const summary = await services.content.install(pack.id);
    const line = `${current === null ? "Installed" : "Updated"} ${summary.name} (${pack.license.id})`;

    await access.record(services, "content", line);

    return { ok: true, summary: line, data: { pack: summary.id, instruments: summary.instruments.length, license: ContentTool.license(pack.license) } };
  }

  private static license(license: ContentLicense): Readonly<Record<string, string>>
  {
    const url = LICENSE_URLS[license.id];
    const credit = ContentTool.credit(license, url);

    return { id: license.id, author: license.author, source: license.source, ...(url === undefined ? {} : { url }), credit };
  }

  private static credit(license: ContentLicense, url: string | undefined): string
  {
    if (url !== undefined) {
      return `Credit ${license.author} with a link to ${url} when you publish music that uses it (NoDAW's song exports add the credit).`;
    }

    return license.id === "CC0-1.0" ? "No credit required." : "Keep the pack's license notice with anything you redistribute; the Content page shows it.";
  }
}
