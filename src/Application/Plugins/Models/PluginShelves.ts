import type { SoundShelfEntry } from "@/Application/Audio/Interfaces/SoundShelfEntry";
import type { SoundShelfItem } from "@/Application/Audio/Interfaces/SoundShelfItem";
import type { SoundShelfListing } from "@/Application/Audio/Interfaces/SoundShelfListing";
import type { SoundShelfPage } from "@/Application/Audio/Interfaces/SoundShelfPage";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import { PluginEffectSorter } from "./PluginEffectSorter";
import type { PluginIndex } from "./PluginIndex";
import { PluginIndexBuilder } from "./PluginIndexBuilder";
import { PresetOrigin } from "./PresetOrigin";
import { RatedPlugins } from "./RatedPlugins";

export class PluginShelves
{
  private static readonly OVERVIEW_PLUGINS = 6;

  private readonly index: PluginIndex;
  private readonly projectSounds: readonly ProjectPluginSound[];
  private readonly instruments: readonly IndexedPlugin[];
  private readonly effects: ReadonlyMap<string, readonly IndexedPlugin[]>;
  private readonly presets: ReadonlyMap<string, readonly IndexedPreset[]>;

  constructor(index: PluginIndex, projectSounds: readonly ProjectPluginSound[])
  {
    const offered = index.allPlugins().filter((plugin) => index.offered(plugin.id)).sort((left, right) => left.name.localeCompare(right.name));

    this.index = index;
    this.projectSounds = projectSounds;
    this.presets = PluginShelves.group(index.allPresets().filter((preset) => index.presetOffered(preset)), (preset) => index.presetHost(preset) ?? preset.pluginId);

    this.instruments = offered
      .filter((plugin) => plugin.kind === "instrument" && !(plugin.features.includes("sampler") && this.presetsOf(plugin).every((preset) => PresetOrigin.of(preset) === null)))
      .sort((left, right) => this.presetsOf(right).length - this.presetsOf(left).length);

    this.effects = PluginEffectSorter.byType(offered.filter((plugin) => plugin.kind === "effect"));
  }

  summary(): readonly string[]
  {
    const named = this.instruments.slice(0, PluginShelves.OVERVIEW_PLUGINS).map((plugin) => `${plugin.name} (${this.presetCount(plugin)})`);
    const more = this.instruments.length > named.length ? `, and ${this.instruments.length - named.length} more` : "";
    const types = [...this.effects].map(([type, plugins]) => `${type} ${plugins.length}`);
    const lines = [`- plugins/instruments (${this.instruments.length}): ${named.length === 0 ? "none installed" : `${named.join(", ")}${more}`}`];

    lines.push(`- plugins/effects (${[...this.effects.values()].flat().length}): ${types.length === 0 ? "none installed" : types.join(", ")}`);

    if (this.projectSounds.length > 0) {
      lines.push(`- plugins/project (${this.projectSounds.length}): sounds the user prepared in a plugin's editor`);
    }

    lines.push(...RatedPlugins.lines(this.index, [...this.instruments, ...[...this.effects.values()].flat()]));

    return lines;
  }

  entry(): SoundShelfEntry
  {
    const effects = [...this.effects.values()].flat().length;

    return { path: "plugins", title: "Installed plugins", count: this.instruments.length + effects, note: `instruments ${this.instruments.length}, effects ${effects}` };
  }

  browse(segments: readonly string[], page: SoundShelfPage): SoundShelfListing | null
  {
    const [group, name, category, ...rest] = segments;

    if (rest.length > 0) {
      return null;
    }

    switch (group) {
      case undefined:
        return { kind: "shelves", path: "plugins", title: "Installed plugins", shelves: this.groups() };

      case "instruments":
        return name === undefined ? this.instrumentShelves() : this.instrument(name, category, page);

      case "effects":
        return category === undefined ? this.effectShelf(name, page) : null;

      case "project":
        return name === undefined ? PluginShelves.page("plugins/project", "Sounds prepared in a plugin's editor", this.projectSounds.map((sound) => this.projectItem(sound)), page) : null;

      default:
        return null;
    }
  }

  private groups(): readonly SoundShelfEntry[]
  {
    const effects = [...this.effects.values()].flat();

    return [
      {
        path: "plugins/instruments",
        title: "Instrument plugins",
        count: this.instruments.length,
        note: this.instruments.map((plugin) => plugin.name).slice(0, PluginShelves.OVERVIEW_PLUGINS).join(", "),
      },
      { path: "plugins/effects", title: "Effect plugins", count: effects.length, note: [...this.effects].map(([type, plugins]) => `${type} ${plugins.length}`).join(", ") },
      ...(this.projectSounds.length === 0 ? [] : [{ path: "plugins/project", title: "Sounds prepared in a plugin's editor", count: this.projectSounds.length }]),
    ];
  }

  private instrumentShelves(): SoundShelfListing
  {
    const shelves = this.instruments.map((plugin) => ({ path: `plugins/instruments/${plugin.slug}`, title: plugin.name, count: this.presetsOf(plugin).length, note: this.categories(plugin) }));

    return { kind: "shelves", path: "plugins/instruments", title: "Instrument plugins", shelves };
  }

  private instrument(slug: string, category: string | undefined, page: SoundShelfPage): SoundShelfListing | null
  {
    const plugin = this.instruments.find((candidate) => candidate.slug === slug);

    if (plugin === undefined) {
      return null;
    }

    const presets = this.presetsOf(plugin);
    const groups = PluginShelves.groupByCategory(presets);
    const path = `plugins/instruments/${plugin.slug}`;

    if (category !== undefined) {
      const chosen = groups.get(category);

      if (chosen === undefined) {
        return null;
      }

      return PluginShelves.page(`${path}/${category}`, `${plugin.name}: ${chosen[0]?.category ?? category}`, chosen.map((preset) => PluginShelves.item(preset, plugin)), page);
    }

    if (groups.size < 2) {
      return PluginShelves.page(path, plugin.name, presets.map((preset) => PluginShelves.item(preset, plugin)), page);
    }

    const shelves = [...groups].map(([id, members]) => ({ path: `${path}/${id}`, title: members[0]?.category ?? id, count: members.length }));

    return { kind: "shelves", path, title: plugin.name, shelves };
  }

  private effectShelf(type: string | undefined, page: SoundShelfPage): SoundShelfListing | null
  {
    if (type === undefined) {
      const shelves = [...this.effects].map(([id, plugins]) => ({ path: `plugins/effects/${id}`, title: id, count: plugins.length, note: PluginEffectSorter.families(plugins) }));

      return { kind: "shelves", path: "plugins/effects", title: "Effect plugins by what they do", shelves };
    }

    const plugins = this.effects.get(type);

    if (plugins === undefined) {
      return null;
    }

    const items = plugins.flatMap((plugin) => this.presetsOf(plugin).map((preset) => PluginShelves.item(preset, plugin)));

    return PluginShelves.page(`plugins/effects/${type}`, `${type} plugins and their presets`, items, page);
  }

  private presetsOf(plugin: IndexedPlugin): readonly IndexedPreset[]
  {
    return this.presets.get(plugin.id) ?? [];
  }

  private presetCount(plugin: IndexedPlugin): string
  {
    const presets = this.presetsOf(plugin).filter((preset) => PresetOrigin.of(preset) !== null).length;

    if (presets === 0) {
      return "default state only";
    }

    return presets === 1 ? "1 preset" : `${presets} presets`;
  }

  private categories(plugin: IndexedPlugin): string
  {
    return [...PluginShelves.groupByCategory(this.presetsOf(plugin))]
      .sort((left, right) => right[1].length - left[1].length)
      .slice(0, 4)
      .map(([id, members]) => `${members[0]?.category ?? id} ${members.length}`)
      .join(", ");
  }

  private projectItem(sound: ProjectPluginSound): SoundShelfItem
  {
    const plugin = this.index.plugin(sound.pluginId);

    return { id: `plugin/${sound.slug}/${sound.name}`, name: sound.name, source: "plugin", about: [plugin?.name ?? sound.pluginId, sound.description].filter((part) => part !== "").join(" — ") };
  }

  private static groupByCategory(presets: readonly IndexedPreset[]): ReadonlyMap<string, readonly IndexedPreset[]>
  {
    return PluginShelves.group(presets, (preset) => PluginIndexBuilder.slugify(preset.category ?? "uncategorized", "uncategorized"));
  }

  private static group<Item>(items: readonly Item[], key: (item: Item) => string): Map<string, Item[]>
  {
    const groups = new Map<string, Item[]>();

    for (const item of items) {
      const id = key(item);
      const members = groups.get(id);

      if (members === undefined) {
        groups.set(id, [item]);
        continue;
      }

      members.push(item);
    }

    return groups;
  }

  private static item(preset: IndexedPreset, plugin: IndexedPlugin): SoundShelfItem
  {
    if (PresetOrigin.of(preset) === null) {
      let about = "as it starts, no preset: not a finished sound, often plain or silent";

      if (plugin.kind === "effect") {
        about = "the effect at its default settings (no preset); tune it with chain.param controls";
      }

      return { id: preset.id, name: plugin.name, source: "plugin", about: `${plugin.name}: ${about}` };
    }

    const about = [plugin.name, preset.category, preset.description].filter((part): part is string => part !== null && part !== "").join(" — ");

    return { id: preset.id, name: preset.name, source: "plugin", about };
  }

  private static page(path: string, title: string, items: readonly SoundShelfItem[], page: SoundShelfPage): SoundShelfListing
  {
    const next = page.offset + page.limit < items.length ? page.offset + page.limit : null;

    return { kind: "sounds", path, title, total: items.length, offset: page.offset, sounds: items.slice(page.offset, page.offset + page.limit), next };
  }
}
