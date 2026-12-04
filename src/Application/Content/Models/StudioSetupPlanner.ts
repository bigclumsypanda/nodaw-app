import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";

import type { StudioSetupItem } from "../Interfaces/StudioSetupItem";
import type { StudioSetupSources } from "../Interfaces/StudioSetupSources";
import type { StudioSetupGroup } from "../Types/StudioSetupGroup";
import type { StudioSetupPreset } from "../Types/StudioSetupPreset";
import { IndexedPackDownload } from "./IndexedPackDownload";
import { LicenseKind } from "./LicenseKind";

export class StudioSetupPlanner
{
  static items(sources: StudioSetupSources): readonly StudioSetupItem[]
  {
    return [
      ...sources.packs.map((pack) => StudioSetupPlanner.pack(pack)),
      ...sources.plugins.filter((plugin) => plugin.compatible && plugin.installed !== plugin.version).map((plugin) => StudioSetupPlanner.plugin(plugin)),
    ];
  }

  static selection(items: readonly StudioSetupItem[], preset: Exclude<StudioSetupPreset, "custom">): ReadonlySet<string>
  {
    return new Set(items.filter((item) => item.presets.includes(preset)).map((item) => item.key));
  }

  static totals(items: readonly StudioSetupItem[], selected: ReadonlySet<string>): { readonly downloadBytes: number; readonly installedBytes: number; readonly count: number }
  {
    const chosen = items.filter((item) => selected.has(item.key));

    return {
      downloadBytes: chosen.reduce((total, item) => total + item.downloadBytes, 0),
      installedBytes: chosen.reduce((total, item) => total + item.installedBytes, 0),
      count: chosen.length,
    };
  }

  static terms(items: readonly StudioSetupItem[], selected: ReadonlySet<string>): readonly StudioSetupItem[]
  {
    return items.filter((item) => selected.has(item.key) && item.terms !== null);
  }

  private static pack(pack: ContentIndexPack): StudioSetupItem
  {
    const group = StudioSetupPlanner.packGroup(pack);
    const model = group === "models";

    return {
      key: `pack:${pack.id}`,
      kind: "pack",
      id: pack.id,
      group,
      name: pack.name,
      summary: pack.summary,
      author: pack.license.author || null,
      models: pack.models ?? [],
      licence: pack.license.id,
      licenceUrl: pack.license.source || null,
      downloadBytes: IndexedPackDownload.bytes(pack),
      installedBytes: pack.installedBytes,
      terms: pack.acceptance?.summary ?? (model ? pack.license.id : null),
      thirdParty: model,
      presets: StudioSetupPlanner.packPresets(pack, group),
    };
  }

  private static plugin(plugin: FreePluginEntry): StudioSetupItem
  {
    const terms = plugin.terms ?? null;

    return {
      key: `plugin:${plugin.id}`,
      kind: "plugin",
      id: plugin.id,
      group: "plugins",
      name: plugin.name,
      summary: plugin.about,
      author: plugin.vendor || null,
      models: [],
      licence: plugin.licence,
      licenceUrl: plugin.licenceUrl ?? plugin.homepage,
      downloadBytes: plugin.bytes,
      installedBytes: plugin.bytes,
      terms,
      thirdParty: true,
      presets: terms === null ? ["recommended", "everything"] : [],
    };
  }

  private static packGroup(pack: ContentIndexPack): StudioSetupGroup
  {
    if ((pack.models ?? []).length > 0) {
      return "models";
    }

    return pack.instruments.length === 0 ? "gear" : "instruments";
  }

  private static packPresets(pack: ContentIndexPack, group: StudioSetupGroup): readonly StudioSetupPreset[]
  {
    const shareAlike = pack.tier === "share-alike" || LicenseKind.isShareAlike(pack.license.id);

    if (shareAlike || pack.acceptance !== undefined) {
      return [];
    }

    if (group === "models") {
      return ["everything"];
    }

    if (pack.tier === "core") {
      return ["minimal", "recommended", "everything"];
    }

    if (pack.tier === "recommended" || group === "gear") {
      return ["recommended", "everything"];
    }

    return ["everything"];
  }
}
