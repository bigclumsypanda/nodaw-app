import type { ContentPackSummary } from "@/Application/Ports/Interfaces/ContentPort";
import type { InstrumentAudition } from "@/Views/Models/Content/Interfaces/InstrumentAudition";

import type { DemoClipControls } from "./DemoClipControls";

export interface UserLibrarySectionProps
{
  readonly packs: readonly ContentPackSummary[];
  readonly demo: DemoClipControls;
  readonly audition: InstrumentAudition | null;
}
