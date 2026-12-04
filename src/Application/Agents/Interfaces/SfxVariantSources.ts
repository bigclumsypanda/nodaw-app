import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";

export interface SfxVariantSources
{
  readonly content: ContentLookup | null;
  readonly samples: ReadonlySet<string>;
}
