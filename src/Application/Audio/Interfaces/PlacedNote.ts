import type { Articulation } from "@/Application/Audio/Types/Articulation";
import type { NoteEvent } from "@/Domain/Music/Expansion/Types/PerformedTypes";

import type { NoteArticulationPlay } from "./NoteArticulationPlay";

export interface PlacedNote
{
  readonly event: NoteEvent;
  readonly id: number;
  readonly articulation: Articulation | null;
  readonly play: NoteArticulationPlay | null;
  readonly onFrame: number;
  readonly writtenEndFrame: number;
  offFrame: number;
}
