import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import type { InstrumentAudition } from "@/Views/Models/Content/Interfaces/InstrumentAudition";

export interface PackInstrumentListProps
{
  readonly pack: ContentPackSummary;
  readonly active: boolean;
  readonly audition: InstrumentAudition | null;
}
