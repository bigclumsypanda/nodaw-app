import type { GearEntry, GearLibraryPort } from "@/Application/Ports/Interfaces/GearLibraryPort";
import { MAX_GEAR_FOLDERS } from "@/Application/Preferences/Config/GearPreferenceConfig";

import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import { MAX_PICKED_GEAR } from "../Config/GearLibraryConfig";

import type { GearItem } from "../Interfaces/GearItem";
import type { GearLibrarySnapshot } from "../Interfaces/GearLibrarySnapshot";
import type { GearPack } from "../Interfaces/GearPack";
import { GearNames } from "./GearNames";

export class GearLibrary
{
  private state: GearLibrarySnapshot = { defaultFolder: "", folders: [], items: [], refused: [], scanning: false, error: null };
  private picked: GearEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private generation = 0;

  private readonly port: GearLibraryPort;
  private readonly preferences: PreferencesService;
  private readonly packs: () => readonly GearPack[];

  constructor(port: GearLibraryPort, preferences: PreferencesService, packs: () => readonly GearPack[])
  {
    this.port = port;
    this.preferences = preferences;
    this.packs = packs;
  }

  snapshot(): GearLibrarySnapshot
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async start(): Promise<void>
  {
    const [defaultFolder, preference] = await Promise.all([this.port.gearDefaultFolder().catch(() => ""), this.preferences.getGear()]);

    this.update({ defaultFolder, folders: preference.folders });
    await this.refresh();
  }

  async refresh(): Promise<void>
  {
    const generation = ++this.generation;
    const packs = this.packs();
    const folders = [...new Set([this.state.defaultFolder, ...this.state.folders, ...packs.map((pack) => pack.path)].filter((folder) => folder !== ""))];

    this.update({ scanning: true, error: null });

    try {
      const scan = await this.port.scanGear(folders);

      if (generation === this.generation) {
        this.update({ items: GearLibrary.identify([...GearLibrary.named(scan.entries, packs), ...this.picked]), refused: scan.refused, scanning: false });
      }
    } catch (error) {
      if (generation === this.generation) {
        this.update({ scanning: false, error: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  async addFolder(folder: string): Promise<void>
  {
    if (this.state.folders.includes(folder) || this.state.folders.length >= MAX_GEAR_FOLDERS) {
      return;
    }

    await this.saveFolders([...this.state.folders, folder]);
  }

  async pickFolder(): Promise<void>
  {
    const folder = await this.port.pickGearFolder();

    if (folder !== null) {
      await this.addFolder(folder);
    }
  }

  async grantFolder(path: string): Promise<string>
  {
    const folder = await this.port.grantGearFolder(path);

    if (!this.state.folders.includes(folder) && this.state.folders.length >= MAX_GEAR_FOLDERS) {
      throw new Error(`the library holds at most ${MAX_GEAR_FOLDERS} folders; remove one on the Plugins page first`);
    }

    await this.addFolder(folder);

    return folder;
  }

  async removeFolder(folder: string): Promise<void>
  {
    await this.saveFolders(this.state.folders.filter((entry) => entry !== folder));
  }

  async pickFiles(): Promise<readonly GearItem[]>
  {
    const scan = await this.port.pickGearFiles();
    const known = new Set(this.state.items.map((item) => item.path));

    this.picked = [...this.picked, ...scan.entries.filter((entry) => !known.has(entry.path))].slice(-MAX_PICKED_GEAR);
    this.update({ items: GearLibrary.identify([...this.state.items, ...this.picked.filter((entry) => !known.has(entry.path))]) });

    const picked = new Set(scan.entries.map((entry) => entry.path));

    return this.state.items.filter((item) => picked.has(item.path));
  }

  item(id: string): GearItem | undefined
  {
    return this.state.items.find((item) => item.id === id);
  }

  async openFolder(): Promise<void>
  {
    await this.port.openGearFolder();
  }

  async bytes(item: GearEntry): Promise<string>
  {
    return this.port.readGear(item.path);
  }

  private async saveFolders(folders: readonly string[]): Promise<void>
  {
    this.update({ folders });
    await this.preferences.setGear({ folders });
    await this.refresh();
  }

  private update(patch: Partial<GearLibrarySnapshot>): void
  {
    this.state = { ...this.state, ...patch };

    for (const listener of this.listeners) {
      listener();
    }
  }

  private static named(entries: readonly GearEntry[], packs: readonly GearPack[]): (GearEntry & { tags?: readonly string[] })[]
  {
    const listed = new Map(packs.flatMap((pack) => pack.gear.map((gear) => [`${pack.path}/${gear.path}`.replaceAll("\\", "/"), gear] as const)));

    return entries.map((entry) => {
      const gear = listed.get(entry.path.replaceAll("\\", "/"));

      return gear === undefined ? entry : { ...entry, name: gear.name, ...(gear.tags === undefined ? {} : { tags: gear.tags }) };
    });
  }

  private static identify(entries: readonly (GearEntry & { tags?: readonly string[] })[]): GearItem[]
  {
    const unique = [...new Map(entries.map((entry) => [entry.path, entry])).values()].sort((left, right) => left.path.localeCompare(right.path));
    const taken = new Set<string>();

    return unique.map((entry) => {
      const base = `${entry.kind}/${GearNames.slug(entry.name)}`;
      const short = `${base}-${GearNames.pathTag(entry.path)}`;
      const id = taken.has(short) ? `${base}-${GearNames.pathTag(entry.path, true)}` : short;

      taken.add(id);

      return { ...entry, id };
    });
  }
}
