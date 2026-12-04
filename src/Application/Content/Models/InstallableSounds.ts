import { SoundPresetCatalog } from "@/Application/Audio/Config/SoundPresets";
import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";

import type { ContentLookup } from "../Interfaces/ContentLookup";
import type { InstallableSound } from "../Interfaces/InstallableSound";
import { IndexedPackDownload } from "./IndexedPackDownload";
import { LicenseKind } from "./LicenseKind";

export class InstallableSounds
{
  static search(input: { query: string; role: string | null; content: ContentLookup; limit: number }): readonly InstallableSound[]
  {
    return input.content.installable()
      .map((pack) => ({ pack, instruments: InstallableSounds.matching(pack, input.query, input.role) }))
      .filter((entry) => entry.instruments.length > 0)
      .slice(0, input.limit)
      .map(({ pack, instruments }) => ({
        installable: true as const,
        pack: pack.id,
        packName: pack.name,
        license: pack.license.id,
        shareAlike: LicenseKind.isShareAlike(pack.license.id),
        downloadMb: Math.ceil(IndexedPackDownload.bytes(pack) / 1_048_576),
        instruments: instruments.map((instrument) => ({ id: instrument.id, name: instrument.name, description: instrument.description })),
      }));
  }

  private static matching(pack: ContentIndexPack, query: string, role: string | null): ContentIndexPack["instruments"]
  {
    return pack.instruments.filter((instrument) => {
      const roleMatches = role === null || instrument.roles.includes(role);
      const queryMatches = query.trim() === "" || SoundPresetCatalog.queryScore(query, `${instrument.id} ${instrument.tags.join(" ")} ${instrument.description}`) > 0;

      return roleMatches && queryMatches;
    });
  }
}
