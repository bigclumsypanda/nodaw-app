import type { AssistantLibraryCandidate, AssistantLocations } from "@/Application/Ports/Interfaces/AssistantStudioPort";

import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";

export class StudioGuide
{
  static async text(dependencies: Pick<MusicToolSetDependencies, "assistantFiles" | "plugins" | "gear">, remote = false): Promise<string>
  {
    const services = dependencies.assistantFiles;
    const locations = await services?.studio.assistantLocations().catch(() => null) ?? null;
    const waiting = locations === null ? [] : await StudioGuide.notImported(dependencies, locations);

    return [
      `# The studio on this computer${locations === null ? "" : ` (${locations.platform})`}`,
      "NoDAW plays every song from its score with the sounds installed here, shared by every project: content packs (recordings, kits, General MIDI), the user's own sample libraries (imported as user packs), CLAP and VST3 plugins (instruments and effects), built-in synths, amp captures and cabinet IRs. find_sounds and browse_sounds search all of them. To add sounds, put the files where NoDAW looks (below) — download them yourself if you can — then call studio refresh: it scans the plugins and the amp and cabinet folders again and imports every new library in the libraries folder.",
      "",
      "## Installed now",
      ...StudioGuide.installed(dependencies, waiting.length),
      "",
      "## Where things go",
      ...StudioGuide.places(dependencies, locations),
      "",
      "## Licenses and activation",
      "Get plugins and libraries from their authors' own pages and respect their licenses. A plugin that needs its license accepted, a serial or an account is installed or activated by the user (its installer or its own window, which NoDAW opens from the track); NoDAW's Plugins page lists every plugin it found. Free plugins NoDAW installs itself: plugins list, then plugins install id=…; one with terms (and content packs with terms) the user installs on the Plugins or Content page, where the terms are shown.",
      ...(remote ? ["", StudioGuide.remoteNote] : []),
    ].join("\n");
  }

  private static readonly remoteNote =
    "You reach NoDAW from another computer: paths and folders name NoDAW's computer, not yours, and files you download stay on yours; hand NoDAW such a file with add_project_file as data (a data: URI).";

  private static installed(dependencies: Pick<MusicToolSetDependencies, "assistantFiles" | "plugins" | "gear">, waiting: number): string[]
  {
    const packs = dependencies.assistantFiles?.content.packs() ?? [];
    const user = packs.filter((pack) => pack.origin === "user");

    const lines = [
      `- Content packs: ${packs.length - user.length} (${packs.filter((pack) => pack.origin !== "user").reduce((sum, pack) => sum + pack.instruments.length, 0)} instruments).`,
      `- The user's sample libraries: ${user.length} imported${waiting > 0 ? `; ${waiting} in the libraries folder not imported yet (studio refresh imports them)` : ""}.`,
    ];

    const index = dependencies.plugins?.index;

    if (index !== undefined) {
      const plugins = index.allPlugins().filter((plugin) => index.offered(plugin.id));
      const instruments = plugins.filter((plugin) => plugin.kind === "instrument").length;

      lines.push(`- Plugins: ${plugins.length} (${instruments} instruments, ${plugins.length - instruments} effects and others).`);
    }

    const gear = dependencies.gear?.library.snapshot();

    if (gear !== undefined) {
      const amps = gear.items.filter((item) => item.kind === "amp").length;

      lines.push(`- Amp captures: ${amps}, cabinet IRs: ${gear.items.length - amps}.`);
    }

    return lines;
  }

  private static places(dependencies: Pick<MusicToolSetDependencies, "plugins" | "gear">, locations: AssistantLocations | null): string[]
  {
    if (locations === null) {
      return ["- File actions need the NoDAW desktop app; here only the installed sounds can be used."];
    }

    const gearFolder = dependencies.gear?.library.snapshot().defaultFolder ?? null;
    const scanned = dependencies.plugins?.manager?.snapshot().locations.filter((location) => location.exists).map((location) => location.path) ?? [];
    const pluginFolders = [locations.clap, locations.vst3].filter((folder) => folder !== null);

    return [
      `- Sample libraries — an SFZ folder, a SoundFont (.sf2/.sf3), Decent Sampler (.dspreset/.dslibrary), a Bitwig .multisample, a DrumGizmo kit, or a .zip of one: one folder per library in ${locations.libraries} (download and unpack into a folder whose name starts with an underscore, which refresh skips, then move it in). A library elsewhere: libraries import path=<absolute path>.`,
      `- Plugins — CLAP (.clap) and VST3 (.vst3 bundles), builds for ${locations.platform}: ${pluginFolders.length === 0 ? "the standard plugin folders" : pluginFolders.join(" and ")}${
        scanned.length === 0 ? "" : `; every scan walks ${scanned.join(", ")}`
      }. Another folder: plugins add_folder path=<absolute path>. SFZ instruments can also become sfizz plugin sounds: plugins add_sfz.`,
      `- Amp captures (.nam) and cabinet IRs (.wav): ${gearFolder ?? "the amp folder"}; another folder: gear add_folder.`,
      `- Exported songs: ${locations.exports} by default (export_songs takes any folder). Projects: any path (save_project path=<folder>/<name>.nodaw).`,
      ...(locations.content === null ? [] : [`- NoDAW's own content folder (never write into it): ${locations.content}.`]),
    ];
  }

  private static async notImported(dependencies: Pick<MusicToolSetDependencies, "assistantFiles">, locations: AssistantLocations): Promise<readonly AssistantLibraryCandidate[]>
  {
    const services = dependencies.assistantFiles;

    if (services === undefined) {
      return [];
    }

    const root = locations.libraries;
    const candidates = await services.studio.assistantLibraryCandidates().catch(() => []);
    const imported = services.content.packs().map((pack) => pack.library?.path).filter((path) => path !== undefined);
    const tops = new Map<string, AssistantLibraryCandidate>();

    for (const candidate of candidates) {
      const separator = candidate.path.charAt(root.length);

      if (!candidate.path.startsWith(root) || (separator !== "/" && separator !== "\\")) {
        continue;
      }

      const name = candidate.path.slice(root.length + 1).split(/[\\/]/)[0] ?? "";
      const top = `${root}${separator}${name}`;

      if (name === "" || name.startsWith("_") || name.startsWith(".") || tops.has(top)) {
        continue;
      }

      if (!imported.some((path) => path === top || path.startsWith(`${top}${separator}`))) {
        tops.set(top, top === candidate.path ? candidate : { path: top, kind: "folder", format: candidate.format, name });
      }
    }

    return [...tops.values()];
  }

  static async newLibraries(dependencies: Pick<MusicToolSetDependencies, "assistantFiles">): Promise<readonly AssistantLibraryCandidate[]>
  {
    const locations = await dependencies.assistantFiles?.studio.assistantLocations().catch(() => null) ?? null;

    return locations === null ? [] : StudioGuide.notImported(dependencies, locations);
  }
}
