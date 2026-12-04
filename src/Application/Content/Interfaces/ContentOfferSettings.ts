import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentModelKind } from "@/Application/Ports/Interfaces/ContentPort";

export interface ContentOfferSettings
{
  readonly index: readonly ContentIndexPack[];
  readonly notOffered: readonly string[];
  readonly disabled: readonly string[];
  readonly hiddenInstruments?: readonly string[];
  readonly modelKinds?: readonly ContentModelKind[];
  readonly soundGeneration?: boolean;
}
