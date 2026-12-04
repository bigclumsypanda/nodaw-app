import type { InstalledInstrument } from "@/Application/Content/Interfaces/InstalledInstrument";
import type { InstalledModel } from "@/Application/Content/Interfaces/InstalledModel";
import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentModelKind } from "@/Application/Ports/Interfaces/ContentPort";
import type { ContentInventory } from "@/Domain/Project/Interfaces/ContentInventory";

export interface ContentLookup extends ContentInventory
{
  instrument(id: string): InstalledInstrument | null;
  instruments(): readonly InstalledInstrument[];
  offered(packId: string): boolean;
  offeredSound(sound: string): boolean;
  installable(): readonly ContentIndexPack[];
  model(kind: ContentModelKind): InstalledModel | null;
  obtainable(kind: ContentModelKind): boolean;
  soundGenerationOn(): boolean;
}
