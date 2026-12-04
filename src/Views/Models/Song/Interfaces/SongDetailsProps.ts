import type { SongSummary } from "@/Application/Songs/Interfaces/SongSummary";

import type { SongListActions } from "./SongListActions";

export interface SongDetailsProps
{
  readonly song: SongSummary;
  readonly score: string;
  readonly active: boolean;
  readonly last: boolean;
  readonly actions: SongListActions;
}
