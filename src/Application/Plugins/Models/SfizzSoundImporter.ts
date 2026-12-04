import type { PluginHostEvent } from "@/Application/Ports/Interfaces/PluginHostEvent";
import type { SfizzLibrarySound } from "@/Application/Ports/Interfaces/SfizzLibrarySounds";
import { ArticulationNameMatcher } from "@/Domain/Plugins/Models/ArticulationNameMatcher";
import { KeyswitchMapBuilder } from "@/Domain/Plugins/Models/KeyswitchMapBuilder";
import { PluginArticulationMapCodec } from "@/Domain/Plugins/Models/PluginArticulationMapCodec";
import type { PluginArticulation, PluginArticulationMap, PluginArticulationOutput } from "@/Domain/Project/Types/PluginArticulationMap";

import { SFIZZ_PLUGIN_ID, SFZ_SOURCE_PREFIX } from "../Config/SfizzConfig";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { PluginLibrarySound } from "../Interfaces/PluginLibrarySound";
import type { PluginServices } from "../Interfaces/PluginServices";
import type { SfizzImportState } from "../Interfaces/SfizzImportState";

export class SfizzSoundImporter
{
  private readonly services: Pick<PluginServices, "index" | "host" | "library">;
  private state: SfizzImportState = { running: false, done: 0, total: 0 };
  private readonly listeners = new Set<() => void>();

  constructor(services: Pick<PluginServices, "index" | "host" | "library">)
  {
    this.services = services;
  }

  plugin(): IndexedPlugin | null
  {
    return this.services.index.usable(SFIZZ_PLUGIN_ID) ? (this.services.index.plugin(SFIZZ_PLUGIN_ID) ?? null) : null;
  }

  pick(kind: "folder" | "file"): Promise<string | null>
  {
    return this.services.host.pickSfzLibrary(kind);
  }

  async add(source: string, origin: "picked" | "assistant"): Promise<{ readonly saved: readonly PluginLibrarySound[]; readonly notes: readonly string[] }>
  {
    const plugin = this.plugin();

    if (plugin === null) {
      throw new Error("Install the sfizz plugin (or switch it on) to add SFZ instruments as its sounds.");
    }

    this.set({ running: true, done: 0, total: 0 });

    try {
      return await this.save(plugin, source, origin);
    } finally {
      this.set({ running: false, done: 0, total: 0 });
    }
  }

  handle(event: PluginHostEvent): void
  {
    if (event.kind === "sfzProgress" && this.state.running) {
      this.set({ running: true, done: event.done, total: event.total });
    }
  }

  snapshot(): SfizzImportState
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private async save(plugin: IndexedPlugin, source: string, origin: "picked" | "assistant"): Promise<{ readonly saved: readonly PluginLibrarySound[]; readonly notes: readonly string[] }>
  {
    const made = await this.services.host.addSfzLibrary(source, origin);
    const notes = [...made.notes];
    const saved: PluginLibrarySound[] = [];

    for (const sound of made.sounds) {
      const { map, unmatched } = SfizzSoundImporter.articulations(sound);

      const entry = await this.services.library.save({
        sound: {
          slug: plugin.slug,
          name: sound.name,
          pluginId: plugin.id,
          pluginVersion: plugin.version,
          origin: null,
          params: {},
          stateSha256: sound.stateSha256,
          description: "",
          articulations: map,
          ...(sound.playableRange ? { playableRange: sound.playableRange } : {}),
        },
        pluginName: plugin.name,
        name: sound.name,
        description: SfizzSoundImporter.description(sound, made.library),
        macros: [],
        source: `${SFZ_SOURCE_PREFIX}${sound.file}`,
      });

      if (unmatched.length > 0) {
        notes.push(`${entry.name}: keyswitches without a NoDAW articulation name (map them by hand in the Sound drawer): ${unmatched.join(", ")}`);
      }

      saved.push(entry);
    }

    return { saved, notes };
  }

  private static articulations(sound: SfizzLibrarySound): { readonly map: PluginArticulationMap | null; readonly unmatched: readonly string[] }
  {
    const entries = sound.keyswitches.map((keyswitch) => ({ title: keyswitch.title, shortTitle: "", key: keyswitch.key, kind: "noteOn" as const }));
    const { map, unmatched } = KeyswitchMapBuilder.build(entries, "sfz");
    const articulations: Record<string, PluginArticulation> = { ...map.articulations };
    const starting = Object.keys(articulations).find((name) => articulations[name]?.outputs.some((output) => output.type === "note" && output.key === sound.defaultKeyswitch));
    const base = starting === undefined ? [] : articulations[starting]!.outputs.filter((output) => output.type === "note");
    const switched = new Map<string, number>();

    for (const control of sound.controls ?? []) {
      const name = ArticulationNameMatcher.match(control.title);

      if (name !== null && !Object.hasOwn(articulations, name) && ![...switched.values()].includes(control.cc)) {
        switched.set(name, control.cc);
        articulations[name] = { title: PluginArticulationMapCodec.title(control.title), outputs: [...base, { type: "cc", controller: control.cc, value: 127, channel: 0 }] };
      }
    }

    if (switched.size > 0 && Object.keys(articulations).length === switched.size) {
      articulations["sustain"] = { title: "Sustain", outputs: [] };
    }

    const off = (name: string): readonly PluginArticulationOutput[] => [...switched].filter(([owner]) => owner !== name).map(([, controller]) => ({ type: "cc", controller, value: 0, channel: 0 }));

    for (const [name, articulation] of Object.entries(articulations)) {
      articulations[name] = { ...articulation, outputs: [...articulation.outputs, ...off(name)] };
    }

    const names = Object.keys(articulations);

    if (names.length === 0) {
      return { map: null, unmatched };
    }

    return { map: { articulations, defaultName: starting ?? (switched.size > 0 && map.defaultName === null ? "sustain" : map.defaultName), source: "sfz" }, unmatched };
  }

  private static description(sound: SfizzLibrarySound, library: string): string
  {
    const tags = sound.tags.filter((tag) => tag !== "user" && tag !== sound.role);
    const words = [sound.role, ...tags].join(", ");

    return `${words}. SFZ instrument "${sound.name}" from ${library}, played by sfizz.`;
  }

  private set(state: SfizzImportState): void
  {
    this.state = state;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
