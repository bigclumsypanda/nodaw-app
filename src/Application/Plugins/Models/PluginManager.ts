import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginSettleSetting } from "@/Application/Ports/Interfaces/PluginSettleSetting";
import { DEFAULT_PLUGINS_PREFERENCE } from "@/Application/Preferences/Config/PluginsPreferenceConfig";
import type { PluginsPreference } from "@/Application/Preferences/Interfaces/PluginsPreference";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";

import type { PluginManagerSnapshot } from "../Interfaces/PluginManagerSnapshot";
import type { PluginRepositoryLike } from "../Interfaces/PluginRepositoryLike";
import type { InstrumentKind } from "../Types/InstrumentKind";
import type { PluginQuality } from "../Types/PluginQuality";
import type { PluginCatalog } from "./PluginCatalog";
import { PluginFolders } from "./PluginFolders";
import type { PluginIndex } from "./PluginIndex";
import { PluginManagerRows } from "./PluginManagerRows";
import { PluginQualitySettings } from "./PluginQualitySettings";
import { PluginSettleSettings } from "./PluginSettleSettings";
import type { PresetFingerprinter } from "./PresetFingerprinter";

export class PluginManager
{
  private readonly index: PluginIndex;
  private readonly catalog: PluginCatalog;
  private readonly host: PluginHostPort;
  private readonly preferences: Pick<PreferencesService, "getPlugins" | "setPlugins"> | null;
  private readonly repository: PluginRepositoryLike | null;
  private preference: PluginsPreference = DEFAULT_PLUGINS_PREFERENCE;
  private locations: PluginManagerSnapshot["locations"] = [];
  private readonly userFolders: PluginFolders;
  private scan: PluginManagerSnapshot["scan"] = null;
  private error: string | null = null;
  private scanning: Promise<void> | null = null;
  private again = false;
  private ready = false;
  private current: PluginManagerSnapshot;
  private readonly listeners = new Set<() => void>();

  private readonly measuring: PresetFingerprinter | null;

  constructor(
    services: { readonly index: PluginIndex; readonly catalog: PluginCatalog; readonly host: PluginHostPort; readonly measuring?: PresetFingerprinter },
    preferences: Pick<PreferencesService, "getPlugins" | "setPlugins"> | null,
    repository: PluginRepositoryLike | null,
  )
  {
    this.index = services.index;
    this.catalog = services.catalog;
    this.host = services.host;
    this.userFolders = new PluginFolders(services.host);
    this.preferences = preferences;
    this.repository = repository;
    this.measuring = services.measuring ?? null;
    this.current = this.build();
    this.index.subscribe(() => this.changed());
    this.measuring?.subscribe(() => this.changed());
  }

  snapshot(): PluginManagerSnapshot
  {
    return this.current;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async start(): Promise<void>
  {
    const stored = (await this.preferences?.getPlugins()) ?? DEFAULT_PLUGINS_PREFERENCE;

    this.preference = { ...stored, settle: PluginSettleSettings.valid(stored.settle), quality: PluginQualitySettings.valid(stored.quality) };
    this.index.setDisabled(this.preference.disabled);
    this.index.setQualityOverrides(this.preference.quality ?? {});
    this.pushSettle();
    this.locations = await this.host.pluginLocations().catch(() => []);
    await this.userFolders.load();

    if (this.repository !== null) {
      await this.index.load(this.repository).catch((error: unknown) => console.warn("[nodaw] stored plugin index", error));
    }

    this.ready = true;
    this.changed();
    await this.refresh();
  }

  async refresh(): Promise<void>
  {
    if (this.scanning !== null) {
      this.again = true;

      return this.scanning;
    }

    this.scanning = this.scanUntilSettled();

    try {
      await this.scanning;
    } finally {
      this.scanning = null;
    }
  }

  private async scanUntilSettled(): Promise<void>
  {
    do {
      this.again = false;
      await this.scanOnce();
    } while (this.again);
  }

  private async scanOnce(): Promise<void>
  {
    this.scan = { done: 0, total: 0 };
    this.error = null;
    this.changed();
    this.locations = await this.host.pluginLocations().catch(() => this.locations);

    try {
      await this.index.refresh(this.host, this.repository);
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.scan = null;
      this.changed();
    }
  }

  progress(done: number, total: number): void
  {
    if (this.scan !== null) {
      this.scan = { done, total };
      this.changed();
    }
  }

  async addFolder(grant?: () => Promise<string | null>): Promise<void>
  {
    const added = await this.userFolders.add(grant).catch((error: unknown) => {
      this.error = error instanceof Error ? error.message : String(error);

      return false;
    });

    this.changed();

    if (added) {
      await this.refresh();
    }
  }

  async removeFolder(folder: string): Promise<void>
  {
    await this.userFolders.remove(folder);
    this.changed();
    await this.refresh();
  }

  async setEnabled(id: string, enabled: boolean): Promise<void>
  {
    const disabled = this.preference.disabled.filter((entry) => entry !== id);

    await this.save({ ...this.preference, disabled: enabled ? disabled : [...disabled, id] });
  }

  async setSettle(id: string, setting: PluginSettleSetting | "auto"): Promise<void>
  {
    const others = Object.fromEntries(Object.entries(this.preference.settle ?? {}).filter(([plugin]) => plugin !== id));

    await this.save({ ...this.preference, settle: setting === "auto" ? others : { ...others, [id]: setting } });
    this.pushSettle();
  }

  async setQuality(id: string, quality: PluginQuality | "none"): Promise<void>
  {
    await this.save({ ...this.preference, quality: PluginQualitySettings.with(this.preference.quality ?? {}, id, { quality }) });
  }

  async setKindOn(id: string, kind: InstrumentKind, on: boolean): Promise<void>
  {
    const disabled = (this.preference.quality?.[id]?.disabledKinds ?? []).filter((entry) => entry !== kind);

    await this.setDisabledKinds(id, on ? disabled : [...disabled, kind]);
  }

  async setDisabledKinds(id: string, disabledKinds: readonly InstrumentKind[]): Promise<void>
  {
    await this.save({ ...this.preference, quality: PluginQualitySettings.with(this.preference.quality ?? {}, id, { disabledKinds }) });
  }

  private pushSettle(): void
  {
    this.host.setPluginSettle(this.preference.settle ?? {}).catch((error: unknown) => console.warn("[nodaw] plugin settle settings", error));
  }

  async retry(path: string): Promise<void>
  {
    await this.host.retryBlockedPlugin(path);
    await this.refresh();
  }

  async retryMeasurements(pluginId: string): Promise<void>
  {
    await this.measuring?.retry(pluginId);
  }

  async acceptNotice(): Promise<void>
  {
    await this.save({ ...this.preference, noticeAccepted: true });
  }

  private async save(next: PluginsPreference): Promise<void>
  {
    this.preference = next;
    this.index.setDisabled(next.disabled);
    this.index.setQualityOverrides(next.quality ?? {});
    this.changed();
    await this.preferences?.setPlugins(next);
  }

  private changed(): void
  {
    const usable = this.index
      .allPlugins()
      .filter((plugin) => this.index.usable(plugin.id))
      .map((plugin) => ({ id: plugin.id, name: plugin.name, vendor: plugin.vendor, version: plugin.version, format: plugin.format, file: plugin.path, kind: plugin.kind }));

    const installed = [...this.catalog.installed().values()];

    if (JSON.stringify(usable) !== JSON.stringify(installed)) {
      this.catalog.replace(usable);
    }

    this.current = this.build();

    for (const listener of this.listeners) {
      listener();
    }
  }

  private build(): PluginManagerSnapshot
  {
    const rows = PluginManagerRows.build(this.index, this.preference, this.measuring?.progress() ?? null);

    return { rows, locations: this.locations, folders: this.userFolders.folders, noticeAccepted: this.preference.noticeAccepted, scan: this.scan, error: this.error, ready: this.ready };
  }
}
