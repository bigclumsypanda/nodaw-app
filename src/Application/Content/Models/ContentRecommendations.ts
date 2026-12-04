import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

import { SAMPLED_SOUND_PATTERN } from "../Config/ContentRecommendationConfig";
import type { ContentLookup } from "../Interfaces/ContentLookup";
import { IndexedPackDownload } from "./IndexedPackDownload";
import { InstalledSoundId } from "./InstalledSoundId";
import { LicenseKind } from "./LicenseKind";

export class ContentRecommendations
{
  static core(content: ContentLookup): readonly ContentIndexPack[]
  {
    return ContentRecommendations.recommendable(content).filter((pack) => pack.tier === "core");
  }

  static forStyle(card: { readonly body: string; readonly template: { readonly tracks: readonly { readonly sound: string }[] } }, content: ContentLookup): readonly ContentIndexPack[]
  {
    const references = [...card.template.tracks.map((track) => track.sound), ...(card.body.match(SAMPLED_SOUND_PATTERN) ?? [])];
    const packIds = new Set(references.map((reference) => InstalledSoundId.packId(reference)).filter((id): id is string => id !== null));

    return ContentRecommendations.recommendable(content).filter((pack) => packIds.has(pack.id));
  }

  static forNewProject(content: ContentLookup): readonly ContentIndexPack[]
  {
    return ContentRecommendations.recommendable(content).filter((pack) => pack.tier === "core" || pack.tier === "recommended");
  }

  private static recommendable(content: ContentLookup): readonly ContentIndexPack[]
  {
    return content.installable().filter((pack) => pack.tier !== "share-alike" && !LicenseKind.isShareAlike(pack.license.id));
  }

  static update(pack: ContentPackSummary, index: readonly ContentIndexPack[]): ContentIndexPack | null
  {
    const indexed = index.find((entry) => entry.id === pack.id);

    if (indexed === undefined) {
      return null;
    }

    const current = pack.revision === null ? pack.version === indexed.version : pack.revision === indexed.revision;

    return current ? null : indexed;
  }

  static downloadBytes(packs: readonly ContentIndexPack[]): number
  {
    return packs.reduce((total, pack) => total + IndexedPackDownload.bytes(pack), 0);
  }

  static installedBytes(packs: readonly ContentIndexPack[]): number
  {
    return packs.reduce((total, pack) => total + pack.installedBytes, 0);
  }
}
