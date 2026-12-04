import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

import { LIBRARY_TOOL_ACTIONS } from "../../Config/StudioToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import { AgentToolValidation } from "../AgentToolValidation";

export class LibrariesTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "libraries",
    description:
      "The user's own sample libraries (SFZ, SoundFont, Decent Sampler, Bitwig multisample, DrumGizmo). list: the libraries found in NoDAW's libraries folder (or in folder) and the imported user packs. import: make a user pack of a library at any absolute path, a listed one or one you put somewhere (its sounds then appear in find_sounds; it plays where it is). reimport: import a user pack's library again after the user changed it. verify: check a user pack's files. remove: delete a user pack (never the library's own files); it cannot be undone, so ask the user in chat first and call with confirmed: true only after they agreed.",
    hints: { destructive: true },
    inputSchema: AgentToolValidation.objectSchema({
      action: { type: "string", enum: [...LIBRARY_TOOL_ACTIONS] },
      path: { type: "string", description: "import: a library path from list. reimport: the library's folder when the pack was unpacked from an archive." },
      folder: { type: "string", description: "list: an absolute folder to look in (default: NoDAW's libraries folder, <Documents>/NoDAW/Libraries)." },
      pack: { type: "string", description: "reimport, verify, remove: the user pack id (user-…)." },
      confirmed: { type: "boolean", description: "remove: the user confirmed the removal in chat." },
    }, ["action"]),
    validateFields: (input) => {
      const action = input["action"];

      if (typeof action !== "string" || !(LIBRARY_TOOL_ACTIONS as readonly string[]).includes(action)) {
        return `action must be one of ${LIBRARY_TOOL_ACTIONS.join(", ")}`;
      }

      for (const key of ["path", "folder", "pack"]) {
        if (input[key] !== undefined && !AgentToolValidation.nonEmptyString(input[key])) {
          return `${key} must be a non-empty string`;
        }
      }

      for (const key of ["confirmed"]) {
        if (input[key] !== undefined && typeof input[key] !== "boolean") {
          return `${key} must be a boolean`;
        }
      }

      if (action === "import" && input["path"] === undefined) {
        return "import needs the path of a listed library";
      }

      if (["reimport", "verify", "remove"].includes(action) && input["pack"] === undefined) {
        return `${action} needs a pack`;
      }

      return null;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...LibrariesTool.definition,
      handle: async (input) => {
        const validation = LibrariesTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          return await LibrariesTool.run(access, services, input);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async run(access: AssistantFileAccess, services: AssistantFileServices, input: NoDawToolInput): Promise<NoDawToolOutcome>
  {
    switch (input["action"]) {
      case "list":
        return LibrariesTool.list(services, typeof input["folder"] === "string" ? input["folder"] : undefined);

      case "import":
        return LibrariesTool.import(access, services, String(input["path"]));

      case "reimport":
        return LibrariesTool.reimport(access, services, { pack: String(input["pack"]), path: typeof input["path"] === "string" ? input["path"] : null });

      case "verify":
        return LibrariesTool.verify(access, services, String(input["pack"]));

      default:
        return LibrariesTool.remove(access, services, { pack: String(input["pack"]), confirmed: input["confirmed"] === true });
    }
  }

  private static async list(services: AssistantFileServices, folder: string | undefined): Promise<NoDawToolOutcome>
  {
    const looked = folder ?? (await services.studio.assistantLocations()).libraries;
    const candidates = (await services.studio.assistantLibraryCandidates(folder)).filter((candidate) => !LibrariesTool.parked(candidate.path, looked));
    const packs = LibrariesTool.userPacks(services);

    const importedFrom = (path: string) =>
      packs.find((pack) => {
        const library = pack.library?.path;

        return library !== undefined && (LibrariesTool.within(library, path) || LibrariesTool.within(path, library));
      })?.id;

    const libraries = candidates.map((candidate) => {
      const imported = importedFrom(candidate.path);

      return { ...candidate, ...(imported === undefined ? {} : { imported }) };
    });

    const waiting = libraries.filter((library) => !("imported" in library)).length;

    return {
      ok: true,
      summary: `${libraries.length} libraries in ${looked}, ${waiting} not imported yet; ${packs.length} user packs`,
      data: {
        folder: looked,
        libraries,
        imported: packs.map((pack) => ({ pack: pack.id, name: pack.name, instruments: pack.instruments.length, library: pack.library?.path ?? null, missing: pack.library?.missing === true })),
      },
    };
  }

  private static within(path: string, folder: string): boolean
  {
    return path === folder || path.startsWith(`${folder}/`) || path.startsWith(`${folder}\\`);
  }

  private static parked(path: string, root: string): boolean
  {
    return LibrariesTool.within(path, root) && path.slice(root.length + 1).split(/[\\/]/).some((segment) => segment.startsWith("_") || segment.startsWith("."));
  }

  private static async import(access: AssistantFileAccess, services: AssistantFileServices, path: string): Promise<NoDawToolOutcome>
  {
    const imported = await services.content.importLibrary(path);
    const summary = `Imported library ${imported.pack.name} from ${path}`;

    await access.record(services, "libraries", summary);

    return {
      ok: true,
      summary,
      data: { pack: imported.pack.id, name: imported.pack.name, instruments: imported.pack.instruments.map((instrument) => instrument.id), notes: imported.notes },
    };
  }

  private static async reimport(access: AssistantFileAccess, services: AssistantFileServices, request: { readonly pack: string; readonly path: string | null }): Promise<NoDawToolOutcome>
  {
    const pack = LibrariesTool.userPack(services, request.pack);

    if (typeof pack === "string") {
      return { ok: false, error: pack };
    }

    const unpacked = pack.library?.path === "library";
    const path = request.path ?? (unpacked ? null : pack.library?.path ?? null);

    if (path === null) {
      return { ok: false, error: `${pack.id} was unpacked from an archive; give the path of the updated library` };
    }

    return LibrariesTool.import(access, services, path);
  }

  private static async verify(access: AssistantFileAccess, services: AssistantFileServices, id: string): Promise<NoDawToolOutcome>
  {
    const pack = LibrariesTool.userPack(services, id);

    if (typeof pack === "string") {
      return { ok: false, error: pack };
    }

    const result = await services.content.verify(pack.id);
    const summary = result.valid ? `Verified ${pack.name}: ${result.checked} files intact` : `Verified ${pack.name}: ${result.issues.length} problems`;

    await access.record(services, "libraries", summary);

    return { ok: true, summary, data: { pack: pack.id, valid: result.valid, checked: result.checked, issues: result.issues.slice(0, 20) } };
  }

  private static async remove(access: AssistantFileAccess, services: AssistantFileServices, request: { readonly pack: string; readonly confirmed: boolean }): Promise<NoDawToolOutcome>
  {
    const pack = LibrariesTool.userPack(services, request.pack);

    if (typeof pack === "string") {
      return { ok: false, error: pack };
    }

    if (!request.confirmed) {
      return {
        ok: false,
        error:
          `Removing ${pack.name} cannot be undone and songs that play it fall back. Ask the user in chat; call again with confirmed: true only after they agreed. The library's own files stay where they are.`,
      };
    }

    await services.content.remove(pack.id);

    const summary = `Removed the user pack ${pack.name} (its library's files stay where they are)`;

    await access.record(services, "libraries", summary);

    return { ok: true, summary, data: { removed: pack.id } };
  }

  private static userPacks(services: AssistantFileServices): readonly ContentPackSummary[]
  {
    return services.content.packs().filter((pack) => pack.origin === "user");
  }

  private static userPack(services: AssistantFileServices, id: string): ContentPackSummary | string
  {
    return LibrariesTool.userPacks(services).find((pack) => pack.id === id) ?? `${id} is not an imported library; libraries list names them`;
  }
}
