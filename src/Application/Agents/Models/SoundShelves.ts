import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { SoundShelfListing } from "@/Application/Audio/Interfaces/SoundShelfListing";
import type { SoundShelfPage } from "@/Application/Audio/Interfaces/SoundShelfPage";
import { LibraryShelves } from "@/Application/Audio/Models/LibraryShelves";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { PluginLibrarySound } from "@/Application/Plugins/Interfaces/PluginLibrarySound";
import { PluginShelves } from "@/Application/Plugins/Models/PluginShelves";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";
import type { SoundShelvesInput } from "../Interfaces/SoundShelvesInput";
import { GearShelves } from "./GearShelves";
import type { MusicToolContext } from "./MusicToolContext";
import { SoundEffectsOverview } from "./SoundEffectsOverview";

export class SoundShelves
{
  private static readonly LIBRARY_PLUGINS = 6;
  private static readonly LIBRARY_NAMES = 6;

  private readonly library: LibraryShelves;
  private readonly plugins: PluginShelves | null;
  private readonly gear: GearShelves;

  constructor(input: SoundShelvesInput)
  {
    this.library = new LibraryShelves(SoundPresetCatalog.search("", input.content));
    this.plugins = input.plugins === null ? null : new PluginShelves(input.plugins, input.projectSounds);
    this.gear = new GearShelves(input.gear ?? []);
  }

  static of(context: MusicToolContext): SoundShelves
  {
    return new SoundShelves({
      content: context.contentLibrary(),
      plugins: context.plugins?.index() ?? null,
      projectSounds: context.project()?.pluginSounds ?? [],
      gear: context.gear?.library.snapshot().items ?? [],
    });
  }

  static studio(dependencies: Pick<MusicToolSetDependencies, "content" | "plugins" | "gear" | "soundEffects">, project: ProjectFile | null): string | null
  {
    if (project === null) {
      return null;
    }

    const content = dependencies.content?.() ?? ContentCatalog.EMPTY;
    const shelves = new SoundShelves({ content, plugins: dependencies.plugins?.index ?? null, projectSounds: project.pluginSounds }).overview();
    const gear = dependencies.gear?.library.snapshot().items ?? [];
    const amps = gear.filter((item) => item.kind === "amp").length;
    const own = new Map<string, number>();
    const lines = [shelves];

    for (const { pack } of content.instruments().filter((entry) => entry.pack.origin === "user")) {
      own.set(pack.name, (own.get(pack.name) ?? 0) + 1);
    }

    if (own.size > 0) {
      lines.push(`The user's own sample libraries: ${[...own].map(([name, count]) => `${name} (${count})`).join(", ")}; they rank with the recordings (find_sounds source=user for only these).`);
    }

    const prepared = SoundShelves.preparedSounds(dependencies.plugins?.library.all() ?? []);

    if (prepared !== null) {
      lines.push(prepared);
    }

    if (gear.length > 0) {
      lines.push(
        `The user's amp library: ${amps} amp captures and ${
          gear.length - amps
        } cabinet IRs (find_sounds source=amp or source=cab by words, browse_sounds path=amp or path=cab for all of them; put one on a track with set_sound amp/cab).`,
      );
    }

    lines.push(SoundEffectsOverview.line(content, dependencies.soundEffects?.list().length ?? 0));

    return lines.join("\n");
  }

  private static preparedSounds(sounds: readonly PluginLibrarySound[]): string | null
  {
    if (sounds.length === 0) {
      return null;
    }

    const byPlugin = new Map<string, string[]>();

    for (const sound of sounds) {
      byPlugin.set(sound.pluginName, [...(byPlugin.get(sound.pluginName) ?? []), sound.name]);
    }

    const plugins = [...byPlugin]
      .sort((left, right) => right[1].length - left[1].length)
      .slice(0, SoundShelves.LIBRARY_PLUGINS)
      .map(([plugin, names]) => {
        const more = names.length > SoundShelves.LIBRARY_NAMES ? ` +${names.length - SoundShelves.LIBRARY_NAMES}` : "";

        return `${plugin}: ${names.slice(0, SoundShelves.LIBRARY_NAMES).join(", ")}${more}`;
      });

    const count = sounds.length === 1 ? "1 sound" : `${sounds.length} sounds`;

    return `The user's plugin sound library: ${count} they prepared (\`plugin-library/<id>\`, first in find_sounds; source=plugin for plugin sounds only) — ${plugins.join("; ")}.`;
  }

  overview(): string
  {
    const lines = [
      "Sound library on this computer, by shelf (count: inner shelves · sources). Open one with browse_sounds path=<shelf> or <shelf>/<inner>; search by words with find_sounds.",
      ...this.library.summary(),
    ];

    if (this.plugins !== null) {
      lines.push("Installed plugins (browse_sounds path=plugins/instruments, plugins/effects/<kind>):", ...this.plugins.summary());
    }

    return lines.join("\n");
  }

  browse(path: string, page: SoundShelfPage): SoundShelfListing | null
  {
    const segments = path.trim().toLowerCase().split("/").filter((segment) => segment !== "");

    if (segments.length === 0) {
      const plugins = this.plugins === null ? [] : [this.plugins.entry()];

      return { kind: "shelves", path: "", title: "Sound library", shelves: [...this.library.shelves(), ...plugins, ...this.gear.entries()] };
    }

    if (segments.length === 1) {
      const gear = this.gear.browse(segments[0] ?? "", page);

      if (gear !== null) {
        return gear;
      }
    }

    if (segments[0] === "plugins") {
      return this.plugins?.browse(segments.slice(1), page) ?? null;
    }

    return this.library.browse(segments.join("/"), page);
  }
}
