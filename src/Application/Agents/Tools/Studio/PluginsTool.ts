import { PLUGINS_TOOL_ACTIONS } from "../../Config/StudioToolConfig";
import type { MusicToolSetDependencies } from "../../Interfaces/MusicToolSetDependencies";
import type { NoDawBoundTool } from "../../Interfaces/NoDawBoundTool";
import { AssistantFileAccess } from "../../Models/AssistantFileAccess";
import type { NoDawToolInput } from "../../Types/NoDawToolInput";
import type { NoDawToolOutcome } from "../../Types/NoDawToolOutcome";
import type { PluginsToolContext } from "../../Types/PluginsToolContext";
import { AgentToolValidation } from "../AgentToolValidation";

export class PluginsTool
{
  static readonly definition = AgentToolValidation.defineMutationTool({
    name: "plugins",
    description:
      "Set up the user's CLAP/VST3 plugins. list: the folders NoDAW scans, how many plugins it found and the free plugins it can install (id, kind, installed). add_folder: add any absolute folder of plugins; NoDAW scans it at once. rescan: scan again after plugins were installed (studio guide names the folders NoDAW scans). install: download and install a free plugin by its list id. add_sfz: make every SFZ instrument of any .sfz file or folder a sound of the sfizz plugin in the user's plugin library (needs sfizz installed). Then find sounds with find_sounds source=plugin or browse_sounds path=plugins.",
    hints: { openWorld: true },
    inputSchema: AgentToolValidation.objectSchema({
      action: { type: "string", enum: [...PLUGINS_TOOL_ACTIONS] },
      path: { type: "string", description: "add_folder: the folder to add; add_sfz: the .sfz file or folder of them." },
      id: { type: "string", description: "install: the free plugin's id from list." },
    }, ["action"]),
    validateFields: (input) => {
      const action = input["action"];

      if (typeof action !== "string" || !(PLUGINS_TOOL_ACTIONS as readonly string[]).includes(action)) {
        return `action must be one of ${PLUGINS_TOOL_ACTIONS.join(", ")}`;
      }

      for (const field of ["path", "id"]) {
        if (input[field] !== undefined && !AgentToolValidation.nonEmptyString(input[field])) {
          return `${field} must be a non-empty string`;
        }
      }

      if ((action === "add_folder" || action === "add_sfz") && input["path"] === undefined) {
        return `${action} needs a path`;
      }

      return action === "install" && input["id"] === undefined ? "install needs an id from list" : null;
    },
  });

  static bind(dependencies: MusicToolSetDependencies): NoDawBoundTool
  {
    const access = new AssistantFileAccess(dependencies);

    return {
      ...PluginsTool.definition,
      handle: async (input) => {
        const validation = PluginsTool.definition.validate(input);

        if (!validation.ok) {
          return { ok: false, error: validation.reason };
        }

        const plugins = dependencies.plugins;
        const manager = plugins?.manager;
        const installer = plugins?.installer;

        if (plugins === undefined || manager === undefined || installer === undefined) {
          return { ok: false, error: "Plugins need the NoDAW desktop app; they are not available here." };
        }

        const services = await access.open();

        if (typeof services === "string") {
          return { ok: false, error: services };
        }

        try {
          return await PluginsTool.run({ access, services, plugins: { ...plugins, manager, installer } }, input);
        } catch (error) {
          return { ok: false, error: AssistantFileAccess.failure(error) };
        }
      },
    };
  }

  private static async run(context: PluginsToolContext, input: NoDawToolInput): Promise<NoDawToolOutcome>
  {
    const { access, services, plugins } = context;

    switch (input["action"]) {
      case "list":
        await plugins.installer.load();

        return PluginsTool.overview(plugins, "Plugins");

      case "rescan": {
        await plugins.manager.refresh();
        await access.record(services, "plugins", "Scanned the plugin folders again");

        return PluginsTool.overview(plugins, "Scanned again");
      }

      case "add_folder":
        return PluginsTool.addFolder(context, String(input["path"]));

      case "add_sfz":
        return PluginsTool.addSfz(context, String(input["path"]));

      default:
        return PluginsTool.install(context, String(input["id"]));
    }
  }

  private static async addFolder(context: PluginsToolContext, path: string): Promise<NoDawToolOutcome>
  {
    const { access, services, plugins } = context;
    const folder = await plugins.host.grantAssistantPluginFolder(path);

    await plugins.manager.addFolder(() => Promise.resolve(folder));
    await access.record(services, "plugins", `Added ${folder} to the plugin folders`);

    return PluginsTool.overview(plugins, `Added ${folder}`);
  }

  private static async addSfz(context: PluginsToolContext, path: string): Promise<NoDawToolOutcome>
  {
    const { access, services, plugins } = context;

    if (plugins.sfizz === undefined) {
      return { ok: false, error: "SFZ instruments become sfizz sounds only in the NoDAW desktop app." };
    }

    const { saved, notes } = await plugins.sfizz.add(path, "assistant");

    await access.record(services, "plugins", `Added ${saved.length} SFZ instruments from ${path} as sfizz sounds`);

    return {
      ok: true,
      summary: `Added ${saved.length} sfizz sounds to the plugin library`,
      data: {
        sounds: saved.map((sound) => ({ id: `plugin-library/${sound.id}`, name: sound.name, about: sound.description })),
        ...(notes.length === 0 ? {} : { notes }),
      },
    };
  }

  private static async install(context: PluginsToolContext, id: string): Promise<NoDawToolOutcome>
  {
    const { access, services, plugins } = context;

    await plugins.installer.load();

    const entry = plugins.installer.snapshot().entries.find((candidate) => candidate.id === id);

    if (entry === undefined) {
      return { ok: false, error: `No free plugin \`${id}\`; plugins list names them.` };
    }

    if (!entry.compatible) {
      return { ok: false, error: `${entry.name} cannot load on this system (its C library is older than the plugin needs).` };
    }

    if (entry.terms !== undefined && entry.terms !== null) {
      return { ok: false, error: `${entry.name} comes with terms the user accepts first: ask them to install it on the Plugins page (Free plugins).` };
    }

    const outcome = await plugins.installer.install(id, false);

    if (outcome !== "done") {
      const reason = plugins.installer.snapshot().errors[id] ?? outcome;

      return { ok: false, error: `Installing ${entry.name} ended: ${reason}.` };
    }

    await access.record(services, "plugins", `Installed ${entry.name} ${entry.version}`);

    return PluginsTool.overview(plugins, `Installed ${entry.name} ${entry.version}`);
  }

  private static overview(plugins: PluginsToolContext["plugins"], lead: string): NoDawToolOutcome
  {
    const snapshot = plugins.manager.snapshot();
    const installed = plugins.index.allPlugins().filter((plugin) => plugins.index.offered(plugin.id));
    const instruments = installed.filter((plugin) => plugin.kind === "instrument").length;

    return {
      ok: true,
      summary: `${lead}: ${installed.length} plugins (${instruments} instruments, ${installed.length - instruments} effects and others)`,
      data: {
        standardFolders: snapshot.locations.filter((location) => location.exists).map((location) => location.path),
        userFolders: snapshot.folders,
        nodawFolder: plugins.installer.snapshot().folder,
        plugins: installed.length,
        instruments,
        ...(snapshot.error === null ? {} : { scanError: snapshot.error }),
        free: plugins.installer.snapshot().entries.map((entry) => ({
          id: entry.id,
          name: entry.name,
          kind: entry.kind,
          installed: entry.installed,
          ...(entry.compatible ? {} : { compatible: false }),
          ...(entry.terms === undefined || entry.terms === null ? {} : { terms: true }),
        })),
      },
    };
  }
}
