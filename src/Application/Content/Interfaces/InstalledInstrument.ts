import type { ContentPackInstrument, ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";

export interface InstalledInstrument
{
  readonly pack: ContentPackSummary;
  readonly instrument: ContentPackInstrument;
}
