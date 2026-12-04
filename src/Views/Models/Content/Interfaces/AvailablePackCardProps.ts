import type { ContentIndexPack } from "@/Application/Ports/Interfaces/ContentIndex";

import type { DemoClipControls } from "./DemoClipControls";

export interface AvailablePackCardProps
{
  readonly pack: ContentIndexPack;
  readonly demo: DemoClipControls;
}
