import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentModelKind, ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentInventoryEntry } from "@/Domain/Project/Interfaces/ContentInventory";

import { NO_CONTENT_OFFERS } from "../Config/ContentOfferConfig";
import type { ContentLookup } from "../Interfaces/ContentLookup";
import type { ContentOfferSettings } from "../Interfaces/ContentOfferSettings";
import type { InstalledInstrument } from "../Interfaces/InstalledInstrument";
import type { InstalledModel } from "../Interfaces/InstalledModel";
import { InstalledSoundId } from "./InstalledSoundId";

export class ContentCatalog implements ContentLookup
{
  static readonly EMPTY = new ContentCatalog([]);

  private readonly packs: readonly ContentPackSummary[];
  private readonly byId: ReadonlyMap<string, ContentPackSummary>;
  private readonly notOffered: ReadonlySet<string>;
  private readonly hidden: ReadonlySet<string>;
  private readonly offers: readonly ContentIndexPack[];
  private readonly soundGeneration: boolean;
  private readonly modelKinds: ReadonlySet<ContentModelKind> | null;

  constructor(packs: readonly ContentPackSummary[], settings: ContentOfferSettings = NO_CONTENT_OFFERS)
  {
    const disabled = new Set(settings.disabled);
    const present = new Set(packs.map((pack) => pack.id));

    this.packs = packs.filter((pack) => pack.error === null && !disabled.has(pack.id) && pack.library?.missing !== true);
    this.byId = new Map(this.packs.map((pack) => [pack.id, pack]));
    this.notOffered = new Set(settings.notOffered);
    this.hidden = new Set(settings.hiddenInstruments ?? []);
    this.offers = settings.index.filter((pack) => !present.has(pack.id) && !this.notOffered.has(pack.id));
    this.soundGeneration = settings.soundGeneration ?? false;
    this.modelKinds = settings.modelKinds === undefined ? null : new Set(settings.modelKinds);
  }

  offered(packId: string): boolean
  {
    return !this.notOffered.has(packId);
  }

  offeredSound(sound: string): boolean
  {
    const instrument = InstalledSoundId.instrumentId(sound);

    return instrument === null || !this.hidden.has(instrument);
  }

  installable(): readonly ContentIndexPack[]
  {
    return this.offers;
  }

  list(): readonly ContentPackSummary[]
  {
    return this.packs;
  }

  lookup(id: string): ContentInventoryEntry | null
  {
    const pack = this.byId.get(id);

    if (pack === undefined) {
      return null;
    }

    return { id: pack.id, version: pack.version, hash: pack.hash, ...(pack.origin === "user" ? { origin: "user" as const } : {}) };
  }

  pack(id: string): ContentPackSummary | null
  {
    return this.byId.get(id) ?? null;
  }

  instrument(id: string): InstalledInstrument | null
  {
    for (const pack of this.packs) {
      const instrument = pack.instruments.find((entry) => entry.id === id);

      if (instrument !== undefined) {
        return { pack, instrument };
      }
    }

    return null;
  }

  model(kind: ContentModelKind): InstalledModel | null
  {
    for (const pack of this.packs) {
      const model = pack.models.find((entry) => entry.kind === kind);

      if (model !== undefined) {
        return { pack, model };
      }
    }

    return null;
  }

  obtainable(kind: ContentModelKind): boolean
  {
    return this.model(kind) !== null || this.modelKinds === null || this.modelKinds.has(kind);
  }

  soundGenerationOn(): boolean
  {
    return this.soundGeneration && this.model("sfx-generator") !== null;
  }

  instruments(): readonly InstalledInstrument[]
  {
    return this.packs.flatMap((pack) => pack.instruments.map((instrument) => ({ pack, instrument })));
  }
}
