import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginEffectDescriptors, PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import type { PluginQualityOverride } from "../Interfaces/PluginQualityOverride";
import type { PluginQualityProfile } from "../Interfaces/PluginQualityProfile";
import type { PluginRepositoryLike } from "../Interfaces/PluginRepositoryLike";
import type { PresetMeasureFailure } from "../Interfaces/PresetMeasureFailure";

import { PluginIdentity } from "./PluginIdentity";
import { PluginIndexBuilder } from "./PluginIndexBuilder";
import { PluginProductResolver } from "./PluginProductResolver";
import { PluginTwinPresets } from "./PluginTwinPresets";
import { PresetFileIdentity } from "./PresetFileIdentity";

export class PluginIndex
{
  private plugins: IndexedPlugin[] = [];
  private presets: IndexedPreset[] = [];
  private byId = new Map<string, IndexedPreset>();
  private pluginsById = new Map<string, IndexedPlugin>();
  private clapIdentities: ReadonlySet<string> | null = null;
  private presetHosts: ReadonlyMap<string, string> | null = null;
  private disabled: ReadonlySet<string> = new Set();
  private qualityOverrides: Readonly<Record<string, PluginQualityOverride>> = {};
  private profiles = new Map<string, PluginQualityProfile>();
  private readonly listeners = new Set<() => void>();

  async load(repository: PluginRepositoryLike): Promise<void>
  {
    const stored = await repository.load();

    this.replace(stored.plugins, stored.presets);
  }

  async refresh(port: Pick<PluginHostPort, "pluginScanReports">, repository: PluginRepositoryLike | null): Promise<void>
  {
    const built = PluginIndexBuilder.build(await port.pluginScanReports(), this.presets);

    this.replace(built.plugins, built.presets);
    await repository?.replace(built.plugins, built.presets).catch((error: unknown) => console.warn("[nodaw] the plugin index was not stored", error));
  }

  replace(plugins: readonly IndexedPlugin[], presets: readonly IndexedPreset[]): void
  {
    this.plugins = [...plugins];
    this.presets = [...presets];
    this.byId = new Map(presets.map((preset) => [preset.id, preset]));
    // Reversed, so the first plugin with an id wins like a lookup through the list.
    this.pluginsById = new Map([...plugins].reverse().map((plugin) => [plugin.id, plugin]));
    this.clapIdentities = null;
    this.presetHosts = null;
    this.profiles.clear();
    this.notify();
  }

  private notify(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }

  setDisabled(ids: readonly string[]): void
  {
    this.disabled = new Set(ids);
    this.clapIdentities = null;
    this.presetHosts = null;
    this.notify();
  }

  setQualityOverrides(overrides: Readonly<Record<string, PluginQualityOverride>>): void
  {
    this.qualityOverrides = overrides;
    this.profiles.clear();
    this.notify();
  }

  profile(id: string): PluginQualityProfile
  {
    const known = this.profiles.get(id);

    if (known !== undefined) {
      return known;
    }

    const plugin = this.plugin(id);
    const profile = PluginProductResolver.profile(plugin ?? { id, name: "", vendor: "", kind: "other" }, this.qualityOverrides[id]);

    this.profiles.set(id, profile);

    return profile;
  }

  presetProfile(preset: Pick<IndexedPreset, "id" | "pluginId">): PluginQualityProfile
  {
    return this.profile(this.presetHost(preset) ?? preset.pluginId);
  }

  usable(id: string): boolean
  {
    return this.plugin(id)?.status === "ok" && !this.disabled.has(id);
  }

  // Bridged builds: offer the VST3, not the CLAP twin; yabridge's CLAP bridge stops answering after a state restore (5.1.1, Wine 10).
  offered(id: string): boolean
  {
    const plugin = this.plugin(id);

    if (plugin === undefined || plugin.measuring || !this.usable(id)) {
      return false;
    }

    if (plugin.bridged) {
      const identity = PluginIdentity.of(plugin);

      return !this.plugins.some((other) =>
        other.id !== plugin.id && this.usable(other.id) && PluginIdentity.of(other) === identity && (!other.bridged || (plugin.format === "clap" && other.format === "vst3"))
      );
    }

    if (plugin.format !== "vst3") {
      return true;
    }

    this.clapIdentities ??= new Set(this.plugins.filter((other) => other.format === "clap" && !other.bridged && this.usable(other.id)).map((other) => PluginIdentity.of(other)));

    return !this.clapIdentities.has(PluginIdentity.of(plugin));
  }

  presetOffered(preset: Pick<IndexedPreset, "id">): boolean
  {
    return this.hosts().has(preset.id);
  }

  presetHost(preset: Pick<IndexedPreset, "id">): string | undefined
  {
    return this.hosts().get(preset.id);
  }

  private hosts(): ReadonlyMap<string, string>
  {
    this.presetHosts ??= PluginTwinPresets.hosts(this);

    return this.presetHosts;
  }

  isDisabled(id: string): boolean
  {
    return this.disabled.has(id);
  }

  allPlugins(): readonly IndexedPlugin[]
  {
    return this.plugins;
  }

  allPresets(): readonly IndexedPreset[]
  {
    return this.presets;
  }

  plugin(id: string): IndexedPlugin | undefined
  {
    return this.pluginsById.get(id);
  }

  preset(id: string): IndexedPreset | undefined
  {
    return this.byId.get(id);
  }

  measured(presetId: string, descriptors: PluginSoundDescriptors, repository: PluginRepositoryLike | null, measuredAs?: IndexedPreset): Promise<void>
  {
    return this.record(presetId, measuredAs, (preset) => ({ ...preset, descriptors }), () => repository?.saveDescriptors(presetId, descriptors, measuredAs), "a preset measurement");
  }

  measuredEffect(presetId: string, effect: PluginEffectDescriptors, repository: PluginRepositoryLike | null, measuredAs?: IndexedPreset): Promise<void>
  {
    return this.record(presetId, measuredAs, (preset) => ({ ...preset, effect }), () => repository?.saveEffect(presetId, effect, measuredAs), "an effect measurement");
  }

  measureFailed(presetId: string, failure: PresetMeasureFailure, repository: PluginRepositoryLike | null, measuredAs?: IndexedPreset): Promise<void>
  {
    return this.record(presetId, measuredAs, (preset) => ({ ...preset, failure }), () => repository?.saveFailure(presetId, failure, measuredAs), "a failed preset measurement");
  }

  private async record(presetId: string, measuredAs: IndexedPreset | undefined, update: (preset: IndexedPreset) => IndexedPreset, save: () => Promise<void> | undefined, what: string): Promise<void>
  {
    if (PresetFileIdentity.still(this.byId.get(presetId), measuredAs) && this.updatePresets([presetId], update)) {
      await save()?.catch((error: unknown) => console.warn(`[nodaw] ${what} was not stored`, error));
    }
  }

  async measureAgain(failed: readonly string[], silent: readonly string[], repository: PluginRepositoryLike | null): Promise<void>
  {
    this.updatePresets(failed, ({ failure: _failure, ...kept }) => kept);
    this.updatePresets(silent, ({ effect: _effect, ...kept }) => ({ ...kept, descriptors: null }));

    for (const forget of [...failed.map((id) => () => repository?.saveFailure(id, null)), ...silent.map((id) => () => repository?.forgetMeasurement(id))]) {
      await forget()?.catch((error: unknown) => console.warn("[nodaw] a preset measured again was not stored", error));
    }
  }

  private updatePresets(presetIds: readonly string[], update: (preset: IndexedPreset) => IndexedPreset): boolean
  {
    const ids = new Set(presetIds.filter((id) => this.byId.has(id)));

    if (ids.size === 0) {
      return false;
    }

    this.presets = this.presets.map((preset) => (ids.has(preset.id) ? update(preset) : preset));

    for (const preset of this.presets.filter((entry) => ids.has(entry.id))) {
      this.byId.set(preset.id, preset);
    }

    this.notify();

    return true;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }
}
