import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";
import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import type { InstrumentAudition } from "@/Views/Models/Content/Interfaces/InstrumentAudition";

import type { DemoClipControls } from "./DemoClipControls";

export interface InstalledPackCardProps
{
  readonly pack: ContentPackSummary;
  readonly indexed: ContentIndexPack | null;
  readonly update: ContentIndexPack | null;
  readonly demo: DemoClipControls;
  readonly audition?: InstrumentAudition | null;
}
